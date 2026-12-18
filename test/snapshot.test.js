import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig } from '../src/config.js';
import {
  MAX_IMAGE_BYTES,
  buildRtspUrl,
  captureSnapshot,
  redactUrl,
  toGladysImage,
} from '../src/swann/snapshot.js';
import { JPEG, createFakeFfmpeg, createFakeRecorder } from './helpers.js';

const config = normalizeConfig({ host: '192.168.1.50', username: 'admin', password: 'p@ss:w/rd' });

// A "JPEG" too heavy for Gladys: a valid header followed by padding.
const HEAVY_JPEG = Buffer.concat([JPEG.subarray(0, 4), Buffer.alloc(MAX_IMAGE_BYTES + 10)]);

test('the RTSP URL follows the Swann path, credentials encoded, and is redacted for logs', () => {
  const url = buildRtspUrl(config, 3);
  assert.equal(url, 'rtsp://admin:p%40ss%3Aw%2Frd@192.168.1.50:554/ch03/1');
  assert.equal(redactUrl(url), 'rtsp://***@192.168.1.50:554/ch03/1');
});

test('a snapshot is one ffmpeg frame of the RTSP stream', async () => {
  const ffmpeg = createFakeFfmpeg();
  const jpeg = await captureSnapshot(config, 2, { spawnImpl: ffmpeg.spawnImpl });
  assert.deepEqual(jpeg, JPEG);
  assert.equal(ffmpeg.calls.length, 1);
  const { command, args } = ffmpeg.calls[0];
  assert.equal(command, 'ffmpeg');
  assert.ok(args.includes('rtsp://admin:p%40ss%3Aw%2Frd@192.168.1.50:554/ch02/1'));
  assert.deepEqual(args.slice(args.indexOf('-frames:v'), args.indexOf('-frames:v') + 2), [
    '-frames:v',
    '1',
  ]);
  assert.match(toGladysImage(jpeg), /^image\/jpg;base64,\/9j\//);
});

test('a heavy frame is downsized through ffmpeg', async () => {
  const ffmpeg = createFakeFfmpeg({ output: (call) => (call === 1 ? HEAVY_JPEG : JPEG) });
  const jpeg = await captureSnapshot(config, 1, { spawnImpl: ffmpeg.spawnImpl });
  assert.deepEqual(jpeg, JPEG);
  assert.equal(ffmpeg.calls.length, 2);
  assert.ok(ffmpeg.calls[1].args.includes('pipe:0'), 'the second run reads the frame on stdin');
});

test('ffmpeg failures are reported without the credentials', async () => {
  const missing = createFakeFfmpeg({
    error: Object.assign(new Error('spawn'), { code: 'ENOENT' }),
  });
  await assert.rejects(
    captureSnapshot(config, 1, { spawnImpl: missing.spawnImpl }),
    /ffmpeg is not installed/,
  );
  const failing = createFakeFfmpeg({
    exitCode: 1,
    stderr: 'rtsp://admin:p%40ss@192.168.1.50:554/ch01/1: 401 Unauthorized',
  });
  await assert.rejects(captureSnapshot(config, 1, { spawnImpl: failing.spawnImpl }), (err) => {
    assert.match(err.message, /401 Unauthorized/);
    assert.doesNotMatch(err.message, /p%40ss/);
    return true;
  });
});

test('a snapshot URL is used instead of RTSP, with Digest authentication', async () => {
  const recorder = createFakeRecorder({
    snapshot: { status: 200, body: JPEG, challenge: 'Digest realm="r", nonce="n", qop="auth"' },
  });
  const ffmpeg = createFakeFfmpeg();
  const withUrl = {
    ...config,
    snapshot_url: 'http://{host}/ISAPI/Streaming/channels/{channel}01/picture',
  };
  const jpeg = await captureSnapshot(withUrl, 4, {
    fetchImpl: recorder.fetchImpl,
    spawnImpl: ffmpeg.spawnImpl,
  });
  assert.deepEqual(jpeg, JPEG);
  assert.equal(ffmpeg.calls.length, 0);
  assert.equal(
    recorder.requests[0].url,
    'http://192.168.1.50/ISAPI/Streaming/channels/401/picture',
  );
  assert.match(recorder.requests[1].headers.Authorization, /^Digest username="admin"/);
});

test('a snapshot URL that answers an error or no JPEG is refused', async () => {
  const withUrl = { ...config, snapshot_url: 'http://{host}/snap.jpg' };
  const notFound = createFakeRecorder({ snapshot: { status: 404, body: '' } });
  await assert.rejects(
    captureSnapshot(withUrl, 1, { fetchImpl: notFound.fetchImpl }),
    /answered HTTP 404/,
  );
  const html = createFakeRecorder({ snapshot: { status: 200, body: '<html></html>' } });
  await assert.rejects(
    captureSnapshot(withUrl, 1, { fetchImpl: html.fetchImpl }),
    /not answer with a JPEG/,
  );
});

test('no capture without an address', async () => {
  await assert.rejects(captureSnapshot(normalizeConfig(), 1), /address is not configured/);
});
