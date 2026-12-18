import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { normalizeConfig } from '../src/config.js';
import { buildDiscoveredDevices, channelOfDevice, createPoller } from '../src/devices/index.js';
import { cameraName, displayName } from '../src/devices/camera.js';
import { SwannRecorder } from '../src/swann/recorder.js';
import { createMemoryStore } from '../src/store.js';
import { createFakeFfmpeg, createFakeRecorder } from './helpers.js';

async function recorderWith(fakeOptions = {}) {
  return new SwannRecorder(normalizeConfig({ host: '192.168.1.50', password: 'pw' }), {
    store: createMemoryStore(),
    fetchImpl: createFakeRecorder(fakeOptions).fetchImpl,
    spawnImpl: createFakeFfmpeg().spawnImpl,
  }).initialize();
}

test('one camera device per channel, with stable ids built on the recorder serial', async () => {
  const gladys = createFakeGladys();
  const devices = buildDiscoveredDevices(gladys, await recorderWith());
  assert.deepEqual(
    devices.map((device) => device.external_id),
    ['ext:test-integration:camera:sn-0042-abc-ch1', 'ext:test-integration:camera:sn-0042-abc-ch2'],
  );
  const [camera] = devices;
  assert.equal(camera.name, 'Swann CH1');
  assert.equal(camera.should_poll, true);
  assert.equal(camera.poll_frequency, DEVICE_POLL_FREQUENCIES.EVERY_MINUTES);
  const [image, motion] = camera.features;
  assert.equal(image.category, DEVICE_FEATURE_CATEGORIES.CAMERA);
  assert.equal(image.type, DEVICE_FEATURE_TYPES.CAMERA.IMAGE);
  assert.equal(image.external_id, 'ext:test-integration:camera:sn-0042-abc-ch1:image');
  assert.equal(motion.category, DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR);
  assert.equal(motion.type, DEVICE_FEATURE_TYPES.SENSOR.BINARY);
  assert.equal(motion.external_id, 'ext:test-integration:camera:sn-0042-abc-ch1:motion');
});

test('every feature carries name, min, max, read_only and has_feedback', async () => {
  const gladys = createFakeGladys();
  for (const device of buildDiscoveredDevices(gladys, await recorderWith())) {
    for (const feature of device.features) {
      assert.equal(typeof feature.name, 'string');
      assert.ok(feature.name.length > 0);
      assert.ok(Number.isFinite(feature.min), `${feature.external_id}: min`);
      assert.ok(Number.isFinite(feature.max), `${feature.external_id}: max`);
      assert.equal(typeof feature.read_only, 'boolean');
      assert.equal(typeof feature.has_feedback, 'boolean');
    }
  }
});

test('the fake Gladys accepts the discovered devices', async () => {
  const gladys = createFakeGladys();
  await gladys.connect();
  await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, await recorderWith()));
  assert.equal(gladys.fake.discoveredDevices.length, 2);
  assert.deepEqual(buildDiscoveredDevices(gladys, null), [], 'nothing before the setup');
});

test('a device external id routes back to its channel', async () => {
  const gladys = createFakeGladys();
  const recorder = await recorderWith();
  assert.equal(channelOfDevice(gladys, recorder, 'ext:test-integration:camera:sn-0042-abc-ch2'), 2);
  assert.equal(channelOfDevice(gladys, recorder, 'ext:test-integration:camera:other-ch1'), null);
  assert.equal(channelOfDevice(gladys, null, 'anything'), null);
});

test('the camera name follows the name the user gave in Gladys', async () => {
  const gladys = createFakeGladys({
    devices: [{ external_id: 'ext:test-integration:camera:sn-0042-abc-ch2', name: 'Garden' }],
  });
  await gladys.connect();
  assert.equal(displayName(gladys, 'sn-0042-abc', 2), 'Garden');
  assert.equal(displayName(gladys, 'sn-0042-abc', 1), cameraName(1));
});

test('the poller applies the configured interval', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  const poller = createPoller();
  const config = normalizeConfig({ poll_frequency: 300 });
  assert.equal(poller.isDue('cam', config), true);
  poller.done('cam');
  t.mock.timers.tick(60_000);
  assert.equal(poller.isDue('cam', config), false);
  t.mock.timers.tick(240_000);
  assert.equal(poller.isDue('cam', config), true);
});
