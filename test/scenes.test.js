import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { setupIntegration } from '../src/integration.js';
import { createMemoryStore } from '../src/store.js';
import { createFakeFfmpeg, createFakeRecorder } from './helpers.js';

const manifest = JSON.parse(
  await readFile(new URL('../gladys-assistant-integration.json', import.meta.url), 'utf8'),
);
const CAM1 = 'ext:test-integration:camera:sn-0042-abc-ch1';

const declarationOf = (list, key) => manifest[list].find((entry) => entry.key === key);
const keysOf = (list) => (list ?? []).map((entry) => entry.key);

async function start(t, { ffmpeg = createFakeFfmpeg() } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-18T10:00:00Z') });
  const gladys = createFakeGladys({
    config: { host: '192.168.1.50', username: 'admin', password: 'pw', motion_events: false },
  });
  const app = setupIntegration(gladys, {
    store: createMemoryStore(),
    fetchImpl: createFakeRecorder().fetchImpl,
    spawnImpl: ffmpeg.spawnImpl,
  });
  await gladys.connect();
  await app.ready;
  // Past the 5 s spacing of the camera images.
  t.mock.timers.tick(10_000);
  t.after(() => app.stop());
  return gladys;
}

test('take_snapshot captures and publishes an image of the chosen camera', async (t) => {
  const gladys = await start(t);
  const before = gladys.fake.cameraImages.length;
  const ack = await gladys.fake.sceneAction('take_snapshot', { camera: CAM1 });
  assert.deepEqual(ack, { success: true, data: { outputs: { captured: true } } });
  assert.equal(gladys.fake.cameraImages.length, before + 1);
  assert.equal(gladys.fake.cameraImages.at(-1).device_external_id, CAM1);
});

test('take_snapshot answers captured: false when the camera does not answer', async (t) => {
  const gladys = await start(t, { ffmpeg: createFakeFfmpeg({ exitCode: 1, stderr: 'down' }) });
  const ack = await gladys.fake.sceneAction('take_snapshot', { camera: CAM1 });
  assert.deepEqual(ack.data.outputs, { captured: false });
  const unknown = await gladys.fake.sceneAction('take_snapshot', { camera: 'ext:x:camera:y' });
  assert.equal(unknown.success, false, 'an unknown camera fails the action');
});

test('refresh_cameras counts the cameras that answer', async (t) => {
  const gladys = await start(t);
  const ack = await gladys.fake.sceneAction('refresh_cameras', {});
  assert.deepEqual(ack.data.outputs, { online_count: 2, offline_count: 0 });
});

test('the outputs returned are the ones the manifest declares', async (t) => {
  const gladys = await start(t);
  const snapshot = await gladys.fake.sceneAction('take_snapshot', { camera: CAM1 });
  assert.deepEqual(
    Object.keys(snapshot.data.outputs),
    keysOf(declarationOf('scene_actions', 'take_snapshot').outputs),
  );
  const refresh = await gladys.fake.sceneAction('refresh_cameras', {});
  assert.deepEqual(
    Object.keys(refresh.data.outputs).sort(),
    keysOf(declarationOf('scene_actions', 'refresh_cameras').outputs).sort(),
  );
});

test('the scene events carry only keys the triggers declare', async (t) => {
  const gladys = await start(t, { ffmpeg: createFakeFfmpeg({ exitCode: 1, stderr: 'down' }) });
  assert.ok(gladys.fake.sceneEvents.length > 0);
  for (const event of gladys.fake.sceneEvents) {
    const declaration = declarationOf('scene_triggers', event.key);
    assert.ok(declaration, `trigger ${event.key} is declared`);
    const declared = new Set([...keysOf(declaration.fields), ...keysOf(declaration.variables)]);
    for (const key of Object.keys(event.data)) {
      assert.ok(declared.has(key), `${event.key}: "${key}" is neither a field nor a variable`);
    }
  }
});
