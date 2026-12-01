const vertexSource = `#version 300 es
out vec2 vScreenUV;

void main() {
  vScreenUV = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(vScreenUV * 2.0 - 1.0, 0.0, 1.0);
}`;

const views = new Map([
  ['compare', 0],
  ['cells', 1],
  ['warp', 2],
  ['uv', 3],
  ['sample', 4],
]);

let alphaLookup;

function alphaColors() {
  const linear = Array.from({ length: 256 }, (_, value) => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return Uint8ClampedArray.from({ length: 256 * 256 }, (_, index) => {
    const value = linear[index % 256] * Math.floor(index / 256) / 255;
    return 255 * (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
  });
}

export function premultiplyRgba(pixels) {
  let transparent = false;
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3];
    if (alpha === 255) continue;
    transparent = true;
    if (!alphaLookup) alphaLookup = alphaColors();
    const offset = alpha * 256;
    pixels[i] = alphaLookup[offset + pixels[i]];
    pixels[i + 1] = alphaLookup[offset + pixels[i + 1]];
    pixels[i + 2] = alphaLookup[offset + pixels[i + 2]];
  }
  return transparent;
}

function transparentColorPixels(canvas) {
  const { width, height } = canvas;
  const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
  if (!premultiplyRgba(data)) return null;

  // Array uploads use explicit row order, so flip into WebGL's origin here.
  const stride = width * 4;
  const row = new Uint8ClampedArray(stride);
  for (let y = 0; y < Math.floor(height / 2); y++) {
    const top = y * stride;
    const bottom = (height - y - 1) * stride;
    row.set(data.subarray(top, top + stride));
    data.copyWithin(top, bottom, bottom + stride);
    data.set(row, bottom);
  }
  return data;
}

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error(`Unable to allocate the ${label} shader.`);

  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const reason = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Unable to compile the ${label} shader. ${reason || ''}`);
  }
  return shader;
}

function createProgram(gl, fragmentSource) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource, 'vertex');
  let fragment;
  let program;
  try {
    fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource, 'UnTilify fragment');
    program = gl.createProgram();
    if (!program) throw new Error('Unable to allocate the WebGL program.');
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`Unable to link the WebGL program. ${gl.getProgramInfoLog(program) || ''}`);
    }
    gl.detachShader(program, vertex);
    gl.detachShader(program, fragment);
    return program;
  } catch (error) {
    if (program) gl.deleteProgram(program);
    throw error;
  } finally {
    gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
  }
}

function uploadTexture(gl, source, internalFormat, label) {
  const texture = gl.createTexture();
  if (!texture) throw new Error(`Unable to allocate the ${label} texture.`);

  try {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const pixels = label === 'color' ? transparentColorPixels(source) : null;
    if (pixels) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      try {
        gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, source.width, source.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      } finally {
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      }
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, source);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    const error = gl.getError();
    if (error !== gl.NO_ERROR) {
      throw new Error(`Unable to upload the ${label} texture (WebGL error ${error}).`);
    }
    return texture;
  } catch (error) {
    gl.deleteTexture(texture);
    throw error;
  }
}

function bounded(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
}

export async function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
  });
  if (!gl) throw new Error('WebGL 2 is unavailable in this browser.');

  const response = await fetch(new URL('../shaders/untilify.glsl', import.meta.url));
  if (!response.ok) throw new Error(`Unable to load the UnTilify shader (HTTP ${response.status}).`);
  const program = createProgram(gl, await response.text());
  const uniforms = Object.fromEntries([
    'Color', 'Normal', 'Viewport', 'SourceSize', 'PixelRatio', 'Split',
    'Zoom', 'Density', 'Rotation', 'Noise', 'View', 'NormalDemo', 'Correction',
  ].map(name => [name, gl.getUniformLocation(program, `u${name}`)]));
  const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  const [maxWidth, maxHeight] = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const maxRenderbufferSize = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
  let source = null;
  let disposed = false;

  gl.useProgram(program);
  gl.uniform1i(uniforms.Color, 0);
  gl.uniform1i(uniforms.Normal, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);

  function validateSource(image, label) {
    if (!Number.isInteger(image?.width) || !Number.isInteger(image?.height)
      || image.width < 1 || image.height < 1
      || image.width > maxTextureSize || image.height > maxTextureSize) {
      throw new RangeError(`The ${label} texture must be between 1 and ${maxTextureSize} pixels per side.`);
    }
  }

  function deleteSource(textures) {
    if (!textures) return;
    gl.deleteTexture(textures.color);
    if (textures.normal) gl.deleteTexture(textures.normal);
  }

  function setSource(colorCanvas, normalCanvas = null) {
    if (disposed || gl.isContextLost()) throw new Error('WebGL is unavailable for texture upload.');
    validateSource(colorCanvas, 'color');
    if (normalCanvas) validateSource(normalCanvas, 'normal');

    gl.activeTexture(gl.TEXTURE0);
    // The color texture decodes to linear light. Normal channels store numeric data.
    const color = uploadTexture(gl, colorCanvas, gl.SRGB8_ALPHA8, 'color');
    let normal = null;
    try {
      if (normalCanvas) normal = uploadTexture(gl, normalCanvas, gl.RGBA8, 'normal');
    } catch (error) {
      gl.deleteTexture(color);
      throw error;
    }

    deleteSource(source);
    source = { color, normal, width: colorCanvas.width, height: colorCanvas.height };
  }

  function render(state) {
    if (disposed || !source || gl.isContextLost()) return;
    const { width, height } = canvas.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;

    const pixelRatio = Math.min(
      globalThis.devicePixelRatio || 1,
      2,
      maxRenderbufferSize / Math.max(width, height),
      maxWidth / width,
      maxHeight / height,
    );
    const pixelWidth = Math.max(1, Math.round(width * pixelRatio));
    const pixelHeight = Math.max(1, Math.round(height * pixelRatio));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

    gl.viewport(0, 0, pixelWidth, pixelHeight);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source.color);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, source.normal || source.color);

    gl.uniform2f(uniforms.Viewport, pixelWidth, pixelHeight);
    gl.uniform2f(uniforms.SourceSize, source.width, source.height);
    gl.uniform1f(uniforms.PixelRatio, pixelRatio);
    gl.uniform1f(uniforms.Split, bounded(state.split, 0, 1, 0.5));
    gl.uniform1f(uniforms.Zoom, bounded(state.zoom, 0.05, 64, 1));
    gl.uniform1f(uniforms.Density, bounded(state.density, 0.05, 64, 2.4));
    gl.uniform1f(uniforms.Rotation, bounded(state.rotation, 0, 1, 1));
    gl.uniform1f(uniforms.Noise, bounded(state.noise, 0, 1, 1));
    gl.uniform1i(uniforms.View, views.get(state.view) ?? 0);
    gl.uniform1i(uniforms.NormalDemo, Boolean(state.normalDemo && source.normal));
    gl.uniform1i(uniforms.Correction, Boolean(state.correction));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    deleteSource(source);
    gl.useProgram(null);
    gl.deleteProgram(program);
    source = null;
  }

  return { maxTextureSize, setSource, render, dispose };
}
