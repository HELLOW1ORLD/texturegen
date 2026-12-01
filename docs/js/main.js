import { createRenderer } from './renderer.js';
import { decodeUpload, imageCanvas, latestTask } from './upload.js';
import { initMathGuide } from './math-guide.js';

const get = (id) => document.getElementById(id);
const stage = get('stage');
const liveCanvas = get('live-canvas');
const methodCanvas = get('method-canvas');
const methodCaption = get('method-caption');
const splitInput = get('split');
const uploadButton = get('upload-button');
const fileInput = get('file-input');
const status = get('status');
const materialButtons = [...document.querySelectorAll('[data-material]')];
const stepButtons = [...document.querySelectorAll('[data-view]')];
const normalButtons = [...document.querySelectorAll('[data-normal]')];
const parameters = ['zoom', 'density', 'rotation', 'noise'];
const canvasTextureLimit = 4096;
const liveControls = [uploadButton, ...materialButtons, get('reset'), ...parameters.map(get)];
const defaults = Object.freeze({ split: 0.5, zoom: 1, density: 2.4, rotation: 1, noise: 1 });
const state = { ...defaults };
const mathGuide = initMathGuide(get('method'), (value) => {
  get('rotation').valueAsNumber = value;
  updateParameter('rotation', value);
  redraw();
});
const runImage = latestTask();
const materials = {
  rocks: { file: 'gray_rocks.jpg', label: 'Gray Rocks · Poly Haven' },
  brick: { file: 'brick_wall_001.jpg', label: 'Brick Wall 001 · Poly Haven' },
};
const steps = {
  warp: '细网格随 RGB 噪声偏移。变形只用于查询单元归属。',
  cells: '每块颜色来自一个 Voronoi 单元。颜色经灰度转换，用来计算该单元的旋转角。',
  uv: '周期网格显示采样坐标的转向与错位。相邻单元的变换可以在边界跳变。',
  sample: '每个像素用重映射坐标读取一次当前源图。相邻单元之间没有加权过渡。',
};

let renderer;
let methodRenderer;
let methodView = 'cells';
let methodWanted = false;
let methodPending = false;
let source;
let dragDepth = 0;
let splitPointer;
let frame = 0;

function setStatus(message = '', tone = '') {
  status.textContent = message;
  status.dataset.tone = tone;
  status.hidden = !message;
}

function showFallback(message) {
  renderer?.dispose();
  renderer = undefined;
  liveCanvas.hidden = true;
  stage.dataset.mode = 'fallback';
  liveControls.forEach((element) => { element.disabled = true; });
  get('current-image').textContent = 'Gray Rocks · Blender 参考图';
  setStatus(message, 'error');
}

function redraw() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (renderer && source) renderer.render({ ...state, view: 'compare' });
    if (methodRenderer && source) methodRenderer.render({ ...state, view: methodView });
  });
}

function setSplit(value) {
  splitInput.value = String(value);
  state.split = Number(splitInput.value) / 100;
  stage.style.setProperty('--split', splitInput.value + '%');
  splitInput.setAttribute('aria-valuetext', '规则平铺占 ' + splitInput.value + '%');
  redraw();
}

function updateParameter(key, value) {
  state[key] = Number(value);
  get(key + '-value').value = {
    zoom: state.zoom + '×',
    density: state.density.toFixed(1),
    rotation: Math.round(100 * state.rotation) + '%',
    noise: Math.round(100 * state.noise) + '%',
  }[key];
  if (key !== 'zoom') mathGuide.update(state);
}

function commitImage(next) {
  if (!renderer) return;
  try {
    renderer.setSource(next.canvas);
  } catch (error) {
    console.warn('TextureGen texture upload:', error);
    throw new Error('无法在当前设备显示这张图片，请尝试较小的文件。');
  }
  source = next;
  liveCanvas.hidden = false;
  stage.dataset.mode = 'live';
  if (methodRenderer) {
    try {
      methodRenderer.setSource(source.canvas);
    } catch {
      clearMethodRenderer();
    }
  }
  materialButtons.forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.material === next.material));
  });
  get('current-image').textContent = next.label;
  setStatus();
  redraw();
  enableMethod();
}

async function loadMaterial(name) {
  const material = materials[name];
  const limit = Math.min(renderer.maxTextureSize, canvasTextureLimit);
  const image = new Image();
  image.src = new URL('../assets/textures/' + material.file, import.meta.url);
  try {
    await image.decode();
  } catch {
    throw new Error('示例贴图加载失败，请重试或上传本地图片。');
  }
  return { canvas: imageCanvas(image, limit), label: material.label, material: name };
}

function reportImageError(error) {
  if (renderer) setStatus(error.message || '无法打开图片。', 'error');
}

function chooseMaterial(name) {
  if (!renderer) return;
  setStatus('正在读取示例图片…');
  return runImage(() => loadMaterial(name), commitImage, reportImageError);
}

function chooseUpload(file) {
  if (!file || !renderer) return;
  setStatus('正在读取图片…');
  const limit = Math.min(renderer.maxTextureSize, canvasTextureLimit);
  return runImage(async () => ({
    canvas: await decodeUpload(file, limit),
    label: file.name,
  }), commitImage, reportImageError);
}

function clearMethodRenderer() {
  methodRenderer?.dispose();
  methodRenderer = undefined;
  methodCanvas.hidden = true;
  get('method-poster').hidden = false;
  methodCaption.textContent = '当前显示 Blender 参考画面。仍可切换步骤查看对应公式。';
}

async function enableMethod() {
  if (!source || !renderer || !methodWanted || methodRenderer || methodPending) return;
  methodPending = true;
  try {
    methodRenderer = await createRenderer(methodCanvas);
    methodRenderer.setSource(source.canvas);
    methodCanvas.hidden = false;
    get('method-poster').hidden = true;
    methodCaption.textContent = steps[methodView];
    redraw();
  } catch {
    clearMethodRenderer();
  } finally {
    methodPending = false;
  }
}

async function start() {
  try {
    renderer = await createRenderer(liveCanvas);
  } catch (error) {
    console.warn('TextureGen WebGL:', error);
    showFallback('当前设备无法实时处理自选图片。这里显示 Blender 生成的静态对比。');
    clearMethodRenderer();
    return;
  }

  liveControls.forEach((element) => { element.disabled = false; });
  if (source) runImage(async () => source, commitImage, reportImageError);
  else await chooseMaterial('rocks');
}

splitInput.addEventListener('input', () => setSplit(splitInput.value));
function seek(pointer) {
  const rect = stage.getBoundingClientRect();
  setSplit(Math.round(100 * Math.min(1, Math.max(0, (pointer.clientX - rect.left) / rect.width))));
}
splitInput.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || splitPointer !== undefined) return;
  event.preventDefault();
  splitInput.focus({ preventScroll: true });
  splitPointer = event.pointerId;
  splitInput.setPointerCapture(event.pointerId);
  seek(event);
});
splitInput.addEventListener('pointermove', (event) => {
  if (splitPointer === event.pointerId) seek(event);
});
splitInput.addEventListener('lostpointercapture', () => { splitPointer = undefined; });

for (const key of parameters) {
  get(key).addEventListener('input', (event) => {
    updateParameter(key, event.target.value);
    redraw();
  });
}
get('reset').addEventListener('click', () => {
  setSplit(100 * defaults.split);
  for (const key of parameters) {
    get(key).value = defaults[key];
    updateParameter(key, defaults[key]);
  }
  redraw();
});
uploadButton.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  chooseUpload(fileInput.files[0]);
  fileInput.value = '';
});
materialButtons.forEach((button) => {
  button.addEventListener('click', () => chooseMaterial(button.dataset.material));
});

function hasFiles(event) {
  return event.dataTransfer?.types.includes('Files');
}
document.addEventListener('dragover', (event) => {
  if (hasFiles(event)) event.preventDefault();
});
document.addEventListener('drop', (event) => {
  if (hasFiles(event)) event.preventDefault();
});
stage.addEventListener('dragenter', (event) => {
  if (!renderer || !hasFiles(event)) return;
  dragDepth += 1;
  stage.dataset.dragging = 'true';
});
stage.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) delete stage.dataset.dragging;
});
stage.addEventListener('drop', (event) => {
  if (!hasFiles(event)) return;
  dragDepth = 0;
  delete stage.dataset.dragging;
  chooseUpload(event.dataTransfer.files[0]);
});

stepButtons.forEach((button) => {
  button.disabled = false;
  button.addEventListener('click', () => {
    methodView = button.dataset.view;
    mathGuide.selectStep(methodView);
    stepButtons.forEach((step) => step.setAttribute('aria-pressed', String(step === button)));
    if (methodRenderer) methodCaption.textContent = steps[methodView];
    methodWanted = true;
    enableMethod();
    redraw();
  });
});
normalButtons.forEach((button) => {
  button.addEventListener('click', () => {
    const enabled = button.dataset.normal === 'on';
    const image = get('normal-reference');
    image.src = new URL('../assets/reference/normal-' + button.dataset.normal + '.webp', import.meta.url);
    image.alt = (enabled ? '开启' : '关闭') + '法线逆旋转后的 Blender 灰岩渲染';
    normalButtons.forEach((option) => option.setAttribute('aria-pressed', String(option === button)));
  });
});

liveCanvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  showFallback('图形上下文已中断。这里显示 Blender 静态对比，恢复后会重新载入当前图片。');
});
liveCanvas.addEventListener('webglcontextrestored', start);
methodCanvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  clearMethodRenderer();
});
methodCanvas.addEventListener('webglcontextrestored', enableMethod);

const resize = new ResizeObserver(redraw);
resize.observe(stage);
resize.observe(methodCanvas.parentElement);
const observer = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  observer.disconnect();
  methodWanted = true;
  enableMethod();
}, { rootMargin: '150px' });
observer.observe(methodCanvas.parentElement);
mathGuide.update(state);
setSplit(50);
start();
