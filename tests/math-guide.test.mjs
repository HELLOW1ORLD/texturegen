import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cellAngle } from '../docs/js/math-guide.js';

test('cell luminance of 0, 0.5, and 1 yields the two endpoints and zero', () => {
  const seed = [0.08, 0.04];
  assert.deepEqual([0, 0.5, 1].map((gray) => cellAngle(gray, 1, seed)), [-4, 0, 4]);
});

test('the rotation parameter scales the angle linearly and zero disables rotation', () => {
  assert.equal(cellAngle(0.75, 0.5, [0.08, 0.04]), 1);
  assert.equal(cellAngle(0.15, 0, [0.08, 0.04]), 0);
});

test('the coordinate-derived range can reverse the gray-to-angle slope', () => {
  assert.equal(cellAngle(0.75, 1, [-0.08, -0.04]), -2);
});
