#version 300 es
precision highp float;
precision highp int;

uniform highp sampler2D uColor;
uniform highp sampler2D uNormal;
uniform vec2 uViewport;
uniform vec2 uSourceSize;
uniform float uPixelRatio;
uniform float uSplit;
uniform float uZoom;
uniform float uDensity;
uniform float uRotation;
uniform float uNoise;
uniform int uView;
uniform bool uNormalDemo;
uniform bool uCorrection;

in vec2 vScreenUV;
out vec4 outColor;

const int COMPARE = 0;
const int CELLS = 1;
const int WARP = 2;
const int UV = 3;

struct VoronoiCell {
  vec2 position;
  vec3 color;
  float distance;
};

uint hashCell(ivec2 position, uint salt) {
  uint bits = uint(position.x) * 0x9e3779b9u ^ uint(position.y) * 0x85ebca77u ^ salt;
  bits = (bits ^ (bits >> 16u)) * 0x7feb352du;
  bits = (bits ^ (bits >> 15u)) * 0x846ca68bu;
  return bits ^ (bits >> 16u);
}

vec3 channels(uint bits) {
  return vec3(uvec3(bits & 1023u, (bits >> 10u) & 1023u, (bits >> 20u) & 1023u)) / 1023.0;
}

vec3 valueNoise(vec2 uv) {
  ivec2 cell = ivec2(floor(uv));
  vec2 t = fract(uv);
  vec2 weight = t * t * (3.0 - 2.0 * t);
  const uint salt = 0x6d2b79f5u;
  vec3 a = channels(hashCell(cell, salt));
  vec3 b = channels(hashCell(cell + ivec2(1, 0), salt));
  vec3 c = channels(hashCell(cell + ivec2(0, 1), salt));
  vec3 d = channels(hashCell(cell + ivec2(1, 1), salt));
  return mix(mix(a, b, weight.x), mix(c, d, weight.x), weight.y);
}

vec3 normalizedFbm(vec2 uv) {
  vec3 total = vec3(0.0);
  float weight = 1.0;
  float weightSum = 0.0;
  // Blender's Detail = 4 adds four detail octaves to the base octave.
  for (int octave = 0; octave <= 4; octave++) {
    total += valueNoise(uv) * weight;
    weightSum += weight;
    uv *= 2.0;
    weight *= 0.553398;
  }
  return total / weightSum;
}

vec2 jitter(ivec2 cell) {
  uint bits = hashCell(cell, 0xa511e9b3u);
  return vec2(uvec2(bits & 65535u, bits >> 16u)) / 65536.0;
}

VoronoiCell nearestCell(vec2 warpedUV) {
  vec2 scaled = warpedUV * uDensity;
  ivec2 cell = ivec2(floor(scaled));
  vec2 withinCell = fract(scaled);
  ivec2 winner = cell;
  vec2 point = jitter(cell);
  vec2 delta = point - withinCell;
  float nearest = dot(delta, delta);

  // A point in the current bucket is at most sqrt(2) units away.
  for (int y = -2; y <= 2; y++) {
    for (int x = -2; x <= 2; x++) {
      ivec2 offset = ivec2(x, y);
      vec2 bucket = vec2(offset);
      vec2 toBounds = max(max(bucket - withinCell, withinCell - bucket - 1.0), 0.0);
      if (dot(toBounds, toBounds) < nearest) {
        ivec2 candidate = cell + offset;
        vec2 candidatePoint = bucket + jitter(candidate);
        vec2 toPoint = candidatePoint - withinCell;
        float distance = dot(toPoint, toPoint);
        if (distance < nearest) {
          winner = candidate;
          point = candidatePoint;
          nearest = distance;
        }
      }
    }
  }

  vec3 color = channels(hashCell(winner, 0x68bc21ebu));
  return VoronoiCell((vec2(cell) + point) / uDensity, color, sqrt(nearest));
}

vec3 linearToSrgb(vec3 linear) {
  linear = clamp(linear, 0.0, 1.0);
  vec3 low = 12.92 * linear;
  vec3 high = 1.055 * pow(linear, vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, lessThanEqual(linear, vec3(0.0031308)));
}

void displayColor(vec3 linear) {
  outColor = vec4(linearToSrgb(linear), 1.0);
}

float gridCoverage(vec2 uv, vec2 width) {
  vec2 edge = abs(fract(uv + 0.5) - 0.5);
  vec2 line = 1.0 - smoothstep(width * 0.4, width * 1.4, edge);
  return max(line.x, line.y);
}

void main() {
  vec2 stageAspect = uViewport / max(uViewport.x, uViewport.y);
  vec2 sourceAspect = min(uSourceSize.x, uSourceSize.y) / uSourceSize;
  vec2 uv = (vScreenUV - 0.5) * stageAspect / uZoom + 0.5;
  vec2 uvDx = dFdx(uv);
  vec2 uvDy = dFdy(uv);
  vec2 lookupUV = uv;
  mat2 rotation = mat2(1.0);

  bool right = vScreenUV.x >= uSplit;
  bool normalDemo = uView == COMPARE && uNormalDemo;
  bool remap = uView != COMPARE || right || normalDemo;
  if (uView == CELLS || uView == WARP || (remap && uRotation != 0.0)) {
    // The 2D plane of the noise color locates the cell. Its pivot rotates the original UV.
    vec2 warpedUV = uv;
    if (uNoise != 0.0) {
      warpedUV += uNoise * normalizedFbm(uv * 3.0).xy;
    }

    if (uView == WARP) {
      vec2 gridUV = warpedUV * 6.0;
      vec2 width = clamp((abs(uvDx) + abs(uvDy)) * 6.0, 0.008, 0.24);
      vec3 color = vec3(0.035, 0.085, 0.12) + vec3(fract(warpedUV), 0.24) * 0.24;
      displayColor(mix(color, vec3(0.64, 0.78, 0.76), gridCoverage(gridUV, width)));
      return;
    }

    VoronoiCell cell = nearestCell(warpedUV);
    if (uView == CELLS) {
      float point = 1.0 - smoothstep(0.028, 0.058, cell.distance);
      displayColor(mix(0.035 + cell.color * 0.52, vec3(0.95, 0.86, 0.57), point));
      return;
    }

    float gray = dot(cell.color, vec3(0.2126, 0.7152, 0.0722));
    float amplitude = (100.0 / 3.0) * (cell.position.x + cell.position.y) * uRotation;
    float angle = (2.0 * gray - 1.0) * amplitude;
    float cosine = cos(angle);
    float sine = sin(angle);
    rotation = mat2(cosine, sine, -sine, cosine);
    lookupUV = cell.position + rotation * (uv - cell.position);
  }

  vec2 repeatScale = 4.0 * sourceAspect;
  vec2 sampleUV = lookupUV * repeatScale;
  // A cell's pivot and angle are constant within that cell.
  vec2 sampleDx = rotation * uvDx * repeatScale;
  vec2 sampleDy = rotation * uvDy * repeatScale;
  if (uView == UV) {
    vec2 width = clamp(abs(sampleDx) + abs(sampleDy), 0.008, 0.24);
    vec3 color = vec3(fract(sampleUV), 0.34) * 0.65 + 0.055;
    displayColor(mix(color, vec3(0.047, 0.072, 0.09), gridCoverage(sampleUV, width)));
    return;
  }

  vec4 material = textureGrad(uColor, sampleUV, sampleDx, sampleDy);
  if (normalDemo) {
    vec3 normal = textureGrad(uNormal, sampleUV, sampleDx, sampleDy).xyz * 2.0 - 1.0;
    if (right && uCorrection) {
      normal.xy = transpose(rotation) * normal.xy;
    }
    normal *= inversesqrt(max(dot(normal, normal), 1e-8));
    const vec3 light = normalize(vec3(0.92, 0.32, 0.24));
    material.rgb *= 0.27 + 0.88 * max(dot(normal, light), 0.0);
  }

  vec2 checkerTile = floor(gl_FragCoord.xy / (12.0 * uPixelRatio));
  float checker = mod(checkerTile.x + checkerTile.y, 2.0);
  vec3 background = vec3(mix(0.036, 0.066, checker));
  displayColor(material.rgb + background * (1.0 - material.a));
}
