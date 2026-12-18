import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizeConfig } from '../src/config.js';
import { SwannRecorder, sanitizeId } from '../src/swann/recorder.js';
import { createMemoryStore, createStore } from '../src/store.js';
import {
  createFakeFfmpeg,
  createFakeRecorder,
  flush,
  motionMessage,
  pullMessagesXml,
} from './helpers.js';

const baseConfig = { host: '192.168.1.50', username: 'admin', password: 'pw' };

function makeRecorder({ config = {}, fake = createFakeRecorder(), store, ffmpeg } = {}) {
  return new SwannRecorder(normalizeConfig({ ...baseConfig, ...config }), {
    store: store ?? createMemoryStore(),
    fetchImpl: fake.fetchImpl,
    spawnImpl: (ffmpeg ?? createFakeFfmpeg()).spawnImpl,
    sleepImpl: async () => {},
  });
}

test('sanitizeId keeps lowercase letters, digits and dashes', () => {
  assert.equal(sanitizeId('SN 0042/ABC'), 'sn-0042-abc');
  assert.equal(sanitizeId('192.168.1.50'), '192-168-1-50');
  assert.equal(sanitizeId(''), '');
});

test('with ONVIF, the recorder id is its serial and the channels its video inputs', async () => {
  const recorder = await makeRecorder({
    fake: createFakeRecorder({ sources: ['A', 'B', 'C', 'D'] }),
  }).initialize();
  assert.equal(recorder.onvifAvailable, true);
  assert.equal(recorder.recorderId, 'sn-0042-abc');
  assert.equal(recorder.info.model, 'NVR-8580');
  assert.deepEqual(recorder.channelNumbers(), [1, 2, 3, 4]);
});

test('without ONVIF, the recorder id is its address and it has one channel', async () => {
  const recorder = await makeRecorder({ fake: createFakeRecorder({ onvif: false }) }).initialize();
  assert.equal(recorder.onvifAvailable, false);
  assert.ok(recorder.onvifError);
  assert.equal(recorder.recorderId, '192-168-1-50');
  assert.deepEqual(recorder.channelNumbers(), [1]);
});

test('the configured number of channels wins over ONVIF', async () => {
  const recorder = await makeRecorder({ config: { channels: 8 } }).initialize();
  assert.equal(recorder.channelNumbers().length, 8);
});

test('the recorder id is remembered: a later start without ONVIF keeps it', async () => {
  const store = createMemoryStore();
  await makeRecorder({ store }).initialize();
  const later = await makeRecorder({
    store,
    fake: createFakeRecorder({ onvif: false }),
  }).initialize();
  assert.equal(later.recorderId, 'sn-0042-abc', 'the external ids must never change');
});

test('the file store persists the recorder ids under the data directory', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'swann-'));
  try {
    await createStore(directory).setRecorderId('NVR.local', 'sn-1');
    assert.equal(await createStore(directory).getRecorderId('nvr.local'), 'sn-1');
    const saved = JSON.parse(await readFile(join(directory, 'swann.json'), 'utf8'));
    assert.deepEqual(saved, { recorders: { 'nvr.local': 'sn-1' } });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('event sources map to channels by token, then by trailing number', async () => {
  const recorder = await makeRecorder({
    fake: createFakeRecorder({ sources: ['VideoSource_1', 'VideoSource_2', 'VideoSource_3'] }),
  }).initialize();
  assert.equal(recorder.channelOfSource('VideoSource_2'), 2);
  assert.equal(recorder.channelOfSource('VideoSourceConfig_3'), 3);
  assert.equal(recorder.channelOfSource('Profile000'), 1);
  assert.equal(recorder.channelOfSource('Channel9'), null, 'no such channel');
  assert.equal(recorder.channelOfSource(null), null);
});

test('capture updates the image and emits the reachability changes', async () => {
  const ffmpeg = createFakeFfmpeg();
  const recorder = await makeRecorder({ ffmpeg }).initialize();
  const changes = [];
  recorder.on('reachability', (...args) => changes.push(args));
  await recorder.capture(1);
  assert.ok(recorder.channel(1).image);
  assert.match(recorder.channel(1).imageHash, /^[a-f0-9]{12}$/);
  assert.deepEqual(changes, [[1, true, null]]);
  await recorder.capture(1);
  assert.equal(changes.length, 1, 'no event without a change');
});

test('a failed capture marks the channel unreachable', async () => {
  const recorder = await makeRecorder({
    ffmpeg: createFakeFfmpeg({ exitCode: 1, stderr: 'Connection refused' }),
  }).initialize();
  const changes = [];
  recorder.on('reachability', (...args) => changes.push(args));
  await assert.rejects(recorder.capture(2), /Connection refused/);
  assert.equal(recorder.channel(2).reachable, false);
  assert.deepEqual(changes, [[2, false, null]]);
  assert.equal(await recorder.captureAll(), 0);
});

test('the motion loop turns ONVIF events into motion changes, then unsubscribes on stop', async () => {
  const fake = createFakeRecorder({
    pulls: [
      pullMessagesXml([motionMessage({ source: 'VideoSource_2', value: 'true' })]),
      pullMessagesXml([
        motionMessage({ source: 'VideoSource_2', value: 'true' }),
        motionMessage({ source: 'VideoSource_2', value: 'false' }),
      ]),
    ],
  });
  const recorder = await makeRecorder({ fake }).initialize();
  const changes = [];
  recorder.on('motion', (...args) => changes.push(args));
  recorder.startMotionEvents();
  await flush(20);
  assert.deepEqual(changes, [
    [2, true],
    [2, false],
  ]);
  assert.ok(recorder.channel(2).lastMotionAt instanceof Date);
  await recorder.stop();
  assert.ok(
    fake.requests.some((request) => request.body.includes('<Unsubscribe')),
    'the subscription is released',
  );
});

test('the motion loop retries after a failure and clears the motion it can no longer follow', async () => {
  let creations = 0;
  const fake = createFakeRecorder({
    pulls: [pullMessagesXml([motionMessage({ source: 'VideoSource_1', value: 'true' })])],
  });
  const fetchImpl = async (url, init) => {
    if (init.body?.includes('CreatePullPointSubscription')) {
      creations += 1;
    }
    // The second pull fails like a recorder that rebooted.
    const pulls = fake.requests.filter((request) => request.body.includes('<PullMessages')).length;
    if (init.body?.includes('<PullMessages') && pulls === 1) {
      fake.requests.push({ url, body: init.body });
      throw new TypeError('fetch failed');
    }
    return fake.fetchImpl(url, init);
  };
  const recorder = await makeRecorder({ fake: { fetchImpl } }).initialize();
  const changes = [];
  recorder.on('motion', (...args) => changes.push(args));
  recorder.startMotionEvents();
  await flush(30);
  assert.deepEqual(changes, [
    [1, true],
    [1, false],
  ]);
  assert.equal(creations, 2, 'a new subscription after the failure');
  await recorder.stop();
});
