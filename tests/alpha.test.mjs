import { test } from 'node:test';
import assert from 'node:assert/strict';
import { premultiplyRgba } from '../docs/js/renderer.js';

test('translucent sRGB texels are premultiplied in linear light', () => {
  const pixels = Uint8ClampedArray.of(255, 128, 0, 128, 2, 4, 6, 255, 250, 60, 120, 0);
  assert.equal(premultiplyRgba(pixels), true);
  assert.deepEqual([...pixels], [188, 93, 0, 128, 2, 4, 6, 255, 0, 0, 0, 0]);
});

test('opaque texels leave the native upload path intact', () => {
  const pixels = Uint8ClampedArray.of(64, 128, 255, 255);
  assert.equal(premultiplyRgba(pixels), false);
  assert.deepEqual([...pixels], [64, 128, 255, 255]);
});
