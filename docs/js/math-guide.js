const exampleSeed = [0.08, 0.04];

export function cellAngle(gray, strength, [x, y]) {
  const amplitude = (100 * (x + y) / 3) * strength;
  return amplitude === 0 ? 0 : (2 * gray - 1) * amplitude;
}

export function initMathGuide(section, onRotationChange) {
  const equationSteps = section.querySelectorAll('[data-equation]');
  const get = (selector) => section.querySelector('#' + selector);
  const gray = get('example-gray');
  const rotation = get('example-rotation');
  const guide = get('angle-guide');
  const line = get('angle-line');
  const point = get('angle-point');
  const toY = (angle) => 85.5 - angle * (111 / 8);

  function plot() {
    const strength = rotation.valueAsNumber;
    const grayValue = gray.valueAsNumber;
    const angle = cellAngle(grayValue, strength, exampleSeed);
    const x = 49 + 287 * grayValue;
    const y = toY(angle);
    line.setAttribute('y1', toY(cellAngle(0, strength, exampleSeed)));
    line.setAttribute('y2', toY(cellAngle(1, strength, exampleSeed)));
    guide.setAttribute('x1', x);
    guide.setAttribute('x2', x);
    guide.setAttribute('y1', y);
    point.setAttribute('cx', x);
    point.setAttribute('cy', y);
    get('example-gray-value').value = grayValue.toFixed(2);
    get('example-rotation-value').value = Math.round(strength * 100) + '%';
    get('example-angle').value = angle.toFixed(2) + ' rad';
  }

  gray.disabled = false;
  rotation.disabled = false;
  gray.addEventListener('input', plot);
  rotation.addEventListener('input', () => onRotationChange(rotation.valueAsNumber));

  return {
    selectStep(view) {
      for (const step of equationSteps) {
        step.toggleAttribute('data-active', step.dataset.equation === view);
      }
    },
    update({ density, noise, rotation: strength }) {
      get('math-density').value = density.toFixed(1);
      get('math-noise').value = noise.toFixed(2);
      rotation.valueAsNumber = strength;
      plot();
    },
  };
}
