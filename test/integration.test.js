// End-to-end: the integration driven by the SDK's fake Gladys, against the
// fake recorder and the fake ffmpeg of ./helpers.js.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { setupIntegration } from '../src/integration.js';
import { createMemoryStore } from '../src/store.js';
import { TEXTS } from '../src/i18n.js';
import {
  createFakeFfmpeg,
  createFakeRecorder,
  flush,
  motionMessage,
  pullMessagesXml,
} from './helpers.js';

const CONFIG = { host: '192.168.1.50', username: 'admin', password: 'pw' };
const CAM1 = 'ext:test-integration:camera:sn-0042-abc-ch1';
const CAM2 = 'ext:test-integration:camera:sn-0042-abc-ch2';

export async function startIntegration({ config = CONFIG, recorder, ffmpeg, devices } = {}) {
  const gladys = createFakeGladys({ config, devices });
  const fake = recorder ?? createFakeRecorder();
  const app = setupIntegration(gladys, {
    store: createMemoryStore(),
    fetchImpl: fake.fetchImpl,
    spawnImpl: (ffmpeg ?? createFakeFfmpeg()).spawnImpl,
    sleepImpl: async () => {},
  });
  await gladys.connect();
  await app.ready;
  return { gladys, app, fake };
}

test('on connection: the cameras are published, imaged, and the status is connected', async () => {
  const { gladys, app } = await startIntegration();
  try {
    assert.deepEqual(
      gladys.fake.discoveredDevices.map((device) => device.external_id),
      [CAM1, CAM2],
    );
    assert.deepEqual(gladys.fake.cameraImages.map((image) => image.device_external_id).sort(), [
      CAM1,
      CAM2,
    ]);
    assert.match(gladys.fake.cameraImages[0].image, /^image\/jpg;base64,/);
    assert.equal(gladys.fake.connectionStatus.connected, true);
    assert.equal(gladys.fake.sceneEvents.length, 0, 'the first check is not a change');
  } finally {
    await app.stop();
  }
});

test('without an address: no device and a status asking for it', async () => {
  const { gladys, app } = await startIntegration({ config: {} });
  assert.deepEqual(gladys.fake.discoveredDevices, []);
  assert.equal(gladys.fake.connectionStatus.connected, false);
  assert.deepEqual(gladys.fake.connectionStatus.message, TEXTS.notConfigured);
  assert.equal(app.recorder, null);
});

test('no camera answering: disconnected status and an offline scene event per camera', async () => {
  const { gladys, app } = await startIntegration({
    ffmpeg: createFakeFfmpeg({ exitCode: 1, stderr: 'No route to host' }),
  });
  try {
    assert.equal(gladys.fake.connectionStatus.connected, false);
    assert.deepEqual(gladys.fake.connectionStatus.message, TEXTS.unreachable);
    const events = gladys.fake.sceneEvents.filter((e) => e.key === 'camera_connection_changed');
    assert.deepEqual(events.map((event) => [event.data.camera, event.data.status]).sort(), [
      [CAM1, 'offline'],
      [CAM2, 'offline'],
    ]);
    assert.equal(events[0].data.camera_name.startsWith('Swann CH'), true);
  } finally {
    await app.stop();
  }
});

test('a camera that comes back fires an online event', async () => {
  let failing = true;
  const ffmpeg = createFakeFfmpeg();
  const spawnImpl = (...args) => {
    if (failing) {
      return createFakeFfmpeg({ exitCode: 1, stderr: 'timeout' }).spawnImpl(...args);
    }
    return ffmpeg.spawnImpl(...args);
  };
  const { gladys, app } = await startIntegration({ ffmpeg: { spawnImpl } });
  try {
    failing = false;
    await app.refreshAll();
    const online = gladys.fake.sceneEvents.filter((event) => event.data.status === 'online');
    assert.equal(online.length, 2);
    assert.equal(gladys.fake.connectionStatus.connected, true);
  } finally {
    await app.stop();
  }
});

test('onGetImage resolves a fresh image of the camera, refuses an unknown device', async () => {
  const { gladys, app } = await startIntegration();
  try {
    const ack = await gladys.fake.getImage({ external_id: CAM2 });
    assert.equal(ack.success, true);
    assert.match(ack.data.image, /^image\/jpg;base64,\/9j\//);
    const unknown = await gladys.fake.getImage({ external_id: 'ext:test-integration:camera:x' });
    assert.equal(unknown.success, false);
  } finally {
    await app.stop();
  }
});

test('onPoll publishes a new image at the configured interval only', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-18T10:00:00Z') });
  const { gladys, app } = await startIntegration({ config: { ...CONFIG, poll_frequency: 300 } });
  try {
    const imagesOf = () =>
      gladys.fake.cameraImages.filter((image) => image.device_external_id === CAM1).length;
    const before = imagesOf();
    t.mock.timers.tick(60_000);
    assert.deepEqual(await gladys.fake.poll({ external_id: CAM1 }), { success: true });
    assert.equal(imagesOf(), before + 1);
    t.mock.timers.tick(60_000);
    await gladys.fake.poll({ external_id: CAM1 });
    assert.equal(imagesOf(), before + 1, 'not due yet');
    t.mock.timers.tick(240_000);
    await gladys.fake.poll({ external_id: CAM1 });
    assert.equal(imagesOf(), before + 2);
  } finally {
    await app.stop();
  }
});

test('an ONVIF motion event sets the motion state, fires motion_detected and pushes an image', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-18T10:00:00Z') });
  const recorder = createFakeRecorder({
    pulls: [
      pullMessagesXml([motionMessage({ source: 'VideoSource_2', value: 'true' })]),
      pullMessagesXml([motionMessage({ source: 'VideoSource_2', value: 'false' })]),
    ],
  });
  const gladys = createFakeGladys({ config: CONFIG });
  const app = setupIntegration(gladys, {
    store: createMemoryStore(),
    fetchImpl: recorder.fetchImpl,
    spawnImpl: createFakeFfmpeg().spawnImpl,
    sleepImpl: async () => {},
  });
  // The first images of the start, 6 s before the motion: the motion image
  // is not throttled by the 5 s spacing.
  await gladys.connect();
  await app.ready;
  t.mock.timers.tick(6_000);
  await flush(30);
  try {
    const states = gladys.fake.states.filter(
      (state) => state.device_feature_external_id === `${CAM2}:motion`,
    );
    assert.deepEqual(
      states.map((state) => state.state),
      [1, 0],
    );
    const events = gladys.fake.sceneEvents.filter((event) => event.key === 'motion_detected');
    assert.equal(events.length, 1, 'one event per detection, none on the clear');
    assert.deepEqual(events[0].data, { camera: CAM2, channel: 2, camera_name: 'Swann CH2' });
    assert.ok(gladys.fake.widgetRefreshes.length > 0, 'the widget is nudged');
  } finally {
    await app.stop();
  }
});

test('motion events are not listened to when disabled in the config', async () => {
  const { app, fake } = await startIntegration({ config: { ...CONFIG, motion_events: false } });
  try {
    await flush(10);
    assert.equal(
      fake.requests.some((request) => request.body.includes('CreatePullPointSubscription')),
      false,
    );
  } finally {
    await app.stop();
  }
});

test('a config update restarts on the new recorder', async () => {
  const { gladys, app } = await startIntegration();
  try {
    await gladys.fake.configUpdated({ ...CONFIG, channels: 3 });
    await app.ready;
    assert.equal(gladys.fake.discoveredDevices.length, 3);
  } finally {
    await app.stop();
  }
});

test('the test_connection action reports ONVIF and the first image', async () => {
  const { gladys, app } = await startIntegration();
  try {
    const ack = await gladys.fake.action('test_connection', {});
    assert.equal(ack.success, true);
    assert.match(
      ack.data.message.en,
      /ONVIF OK \(Swann NVR-8580\), 2 channel\(s\)\. Channel 1 image received\./,
    );
    assert.ok(ack.data.message.fr && ack.data.message.de && ack.data.message.es);
  } finally {
    await app.stop();
  }
});

test('the test_connection action explains a missing ONVIF and a failed image', async () => {
  const { gladys, app } = await startIntegration({
    recorder: createFakeRecorder({ onvif: false }),
    ffmpeg: createFakeFfmpeg({ exitCode: 1, stderr: '401 Unauthorized' }),
  });
  try {
    const ack = await gladys.fake.action('test_connection', {});
    assert.match(ack.data.message.en, /ONVIF unavailable/);
    assert.match(ack.data.message.en, /Channel 1 image failed: .*401 Unauthorized/);
  } finally {
    await app.stop();
  }
});

test('a scan re-publishes the cameras', async () => {
  const { gladys, app } = await startIntegration();
  try {
    const publications = () =>
      gladys.fake.requests.filter((request) => request.path.startsWith('/discover')).length;
    const before = publications();
    await gladys.fake.scanRequest();
    assert.equal(publications(), before + 1);
    assert.equal(gladys.fake.discoveredDevices.length, 2);
  } finally {
    await app.stop();
  }
});

test('shutdown releases the ONVIF subscription', async () => {
  const { app, fake } = await startIntegration();
  await flush(10);
  await app.stop();
  assert.ok(fake.requests.some((request) => request.body.includes('<Unsubscribe')));
});
