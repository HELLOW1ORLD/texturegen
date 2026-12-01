import { test } from 'node:test';
import assert from 'node:assert/strict';
import { latestTask, textureDimensions } from '../docs/js/upload.js';

test('texture dimensions preserve aspect ratio and fit both GPU axes', () => {
  assert.deepEqual(textureDimensions(1600, 900, 2048), { width: 1600, height: 900 });
  assert.deepEqual(textureDimensions(8000, 4000, 2048), { width: 2048, height: 1024 });
  assert.deepEqual(textureDimensions(2, 8000, 2048), { width: 1, height: 2048 });
  assert.throws(() => textureDimensions(0, 800, 2048), RangeError);
});

test('a slower image finishing last cannot replace a newer choice', async () => {
  let finishOld;
  const old = new Promise((resolve) => { finishOld = resolve; });
  const commits = [];
  const run = latestTask();
  const first = run(() => old, (value) => commits.push(value), assert.fail);
  await run(async () => 'new', (value) => commits.push(value), assert.fail);
  finishOld('old');
  await first;
  assert.deepEqual(commits, ['new']);
});

test('a current decode error is reported and a superseded error is ignored', async () => {
  let failOld;
  const old = new Promise((resolve, reject) => { failOld = reject; });
  const errors = [];
  const run = latestTask();
  const first = run(() => old, assert.fail, (error) => errors.push(error.message));
  await run(async () => { throw new Error('current'); }, assert.fail, (error) => errors.push(error.message));
  failOld(new Error('obsolete'));
  await first;
  assert.deepEqual(errors, ['current']);
});
