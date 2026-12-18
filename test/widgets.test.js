import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateWidgetContent, validateWidgetImage } from '@gladysassistant/integration-sdk';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { setupIntegration } from '../src/integration.js';
import { createMemoryStore } from '../src/store.js';
import { CAMERAS_OVERVIEW_WIDGET } from '../src/widgets.js';
import { TEXTS } from '../src/i18n.js';
import { createFakeFfmpeg, createFakeRecorder } from './helpers.js';

const CONFIG = { host: '192.168.1.50', username: 'admin', password: 'pw', motion_events: false };
const CAM2 = 'ext:test-integration:camera:sn-0042-abc-ch2';

async function start(t, { config = CONFIG, ffmpeg = createFakeFfmpeg() } = {}) {
  const gladys = createFakeGladys({ config });
  const app = setupIntegration(gladys, {
    store: createMemoryStore(),
    fetchImpl: createFakeRecorder().fetchImpl,
    spawnImpl: ffmpeg.spawnImpl,
  });
  await gladys.connect();
  await app.ready;
  t.after(() => app.stop());
  return { gladys, app };
}

const getContent = async (gladys, settings = {}) => {
  const ack = await gladys.fake.widgetGet(CAMERAS_OVERVIEW_WIDGET, { settings, language: 'fr' });
  assert.equal(ack.success, true);
  return ack.data.content;
};

test('the overview shows the cameras online, the motion, an image and every channel', async (t) => {
  const { gladys } = await start(t);
  const content = await getContent(gladys);
  assert.deepEqual(validateWidgetContent(content), [], 'rendered exactly as sent');
  const byType = (type) => content.components.filter((component) => component.type === type);
  const [online, motion] = byType('value');
  assert.equal(online.value, '2/2');
  assert.equal(motion.value, 0);
  assert.match(byType('image')[0].key, /^snapshot-1-[a-f0-9]{12}$/);
  assert.deepEqual(
    byType('status')[0].items.map((item) => [item.label, item.value]),
    [
      ['Swann CH1', TEXTS.online],
      ['Swann CH2', TEXTS.online],
    ],
  );
  assert.equal(byType('button')[0].action.key, 'refresh');
});

test('the widget shows the camera picked in its settings, and serves its image', async (t) => {
  const { gladys } = await start(t);
  const content = await getContent(gladys, { camera: CAM2 });
  const image = content.components.find((component) => component.type === 'image');
  assert.match(image.key, /^snapshot-2-/);
  const ack = await gladys.fake.widgetGetImage(image.key);
  assert.equal(ack.success, true);
  const base64 = ack.data.image ?? ack.data;
  assert.deepEqual(validateWidgetImage(base64), []);
  const stale = await gladys.fake.widgetGetImage('snapshot-2-000000000000');
  assert.equal(stale.success, false);
});

test('offline cameras and the absence of image are shown', async (t) => {
  const { gladys } = await start(t, { ffmpeg: createFakeFfmpeg({ exitCode: 1, stderr: 'down' }) });
  const content = await getContent(gladys);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.equal(content.components[0].value, '0/2');
  assert.ok(
    content.components.some(
      (component) => JSON.stringify(component.text) === JSON.stringify(TEXTS.noImage),
    ),
  );
  const status = content.components.find((component) => component.type === 'status');
  assert.deepEqual(status.items[0].value, TEXTS.offline);
});

test('the refresh button refreshes every camera and answers a toast', async (t) => {
  const { gladys } = await start(t);
  const ack = await gladys.fake.widgetAction(CAMERAS_OVERVIEW_WIDGET, 'refresh', {}, {});
  assert.equal(ack.success, true);
  assert.equal(ack.data.message?.en ?? ack.data.en, '2 of 2 cameras answered.');
  const unknown = await gladys.fake.widgetAction(CAMERAS_OVERVIEW_WIDGET, 'nope', {}, {});
  assert.equal(unknown.success, false);
});

test('before the setup, the widget asks for the address', async (t) => {
  const { gladys } = await start(t, { config: {} });
  const content = await getContent(gladys);
  assert.deepEqual(validateWidgetContent(content), []);
  assert.deepEqual(content.components, [{ type: 'text', text: TEXTS.notConfigured }]);
});
