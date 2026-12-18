// -----------------------------------------------------------------------------
// Camera snapshots.
//
// Two local paths, both resolved as a JPEG Buffer of at most 150 KB (the
// Gladys camera image budget):
//   - a snapshot URL template (HTTP JPEG endpoint of the recorder or camera,
//     Digest/Basic authentication), when the user fills one in;
//   - otherwise one frame grabbed by ffmpeg from the RTSP stream every Swann
//     recorder serves (`rtsp://host:554/ch01/1`).
// ffmpeg also downsizes an HTTP snapshot that is too heavy.
// -----------------------------------------------------------------------------

import { spawn } from 'node:child_process';
import { fillTemplate } from '../config.js';
import { httpRequest } from './http.js';

export const MAX_IMAGE_BYTES = 150 * 1024;

// onGetImage is acked under 15 s: leave room for the round trip to Gladys.
const FFMPEG_TIMEOUT_MS = 12_000;
const HTTP_TIMEOUT_MS = 8_000;

// Width of a snapshot: the dashboard renders it well under 800 px, and a
// 800 px wide JPEG at medium quality stays far below 150 KB.
const SNAPSHOT_WIDTH = 800;
const FALLBACK_WIDTH = 640;

export function isJpeg(buffer) {
  return buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
}

/** RTSP URL of one channel, credentials included (never log it). */
export function buildRtspUrl(config, channel) {
  const auth = config.username
    ? `${encodeURIComponent(config.username)}:${encodeURIComponent(config.password)}@`
    : '';
  const path = fillTemplate(config.rtsp_path, { host: config.host, channel });
  return `rtsp://${auth}${config.host}:${config.rtsp_port}${path}`;
}

/** Same URL without the credentials, for the logs and the error messages. */
export function redactUrl(url) {
  return url.replace(/\/\/[^@/]*@/, '//***@');
}

/**
 * Run ffmpeg and collect its stdout. Rejects on a non-zero exit, a timeout or
 * a missing binary, with a message free of credentials.
 */
export function runFfmpeg(args, { input, spawnImpl = spawn, timeoutMs = FFMPEG_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl('ffmpeg', args, { stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (err) {
      reject(new Error(`ffmpeg could not start: ${err.message}`));
      return;
    }
    const chunks = [];
    let stderr = '';
    let settled = false;
    const finish = (err, value) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (err) {
        reject(err);
      } else {
        resolve(value);
      }
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new Error(`ffmpeg timed out after ${timeoutMs / 1000} s`));
    }, timeoutMs);
    child.stdout.on('data', (chunk) => chunks.push(chunk));
    child.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk}`.slice(-500);
    });
    child.on('error', (err) => {
      const reason = err.code === 'ENOENT' ? 'ffmpeg is not installed' : err.message;
      finish(new Error(reason));
    });
    child.on('close', (code) => {
      if (code === 0) {
        finish(null, Buffer.concat(chunks));
      } else {
        const detail = redactUrl(stderr.trim());
        finish(new Error(`ffmpeg failed (code ${code})${detail ? `: ${detail}` : ''}`));
      }
    });
    if (input) {
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }
  });
}

function jpegOutputArgs(width, quality) {
  return [
    '-frames:v',
    '1',
    '-vf',
    `scale='min(${width},iw)':-2`,
    '-q:v',
    String(quality),
    '-f',
    'image2',
    '-c:v',
    'mjpeg',
    'pipe:1',
  ];
}

function checkImage(buffer) {
  if (!isJpeg(buffer)) {
    throw new Error('the camera did not answer with a JPEG image');
  }
  if (buffer.length > MAX_IMAGE_BYTES) {
    throw new Error(`the image weighs ${Math.round(buffer.length / 1024)} KB (150 KB at most)`);
  }
  return buffer;
}

/** Re-encode a JPEG smaller, through ffmpeg. */
async function shrinkJpeg(buffer, deps) {
  const args = ['-hide_banner', '-loglevel', 'error', '-i', 'pipe:0'];
  return runFfmpeg([...args, ...jpegOutputArgs(FALLBACK_WIDTH, 12)], { ...deps, input: buffer });
}

async function captureFromUrl(config, channel, deps) {
  const url = fillTemplate(config.snapshot_url, { host: config.host, channel });
  const response = await httpRequest(url, {
    username: config.username,
    password: config.password,
    timeoutMs: HTTP_TIMEOUT_MS,
    fetchImpl: deps.fetchImpl,
  });
  if (response.status === 401) {
    throw new Error('the snapshot URL refused the username or password (HTTP 401)');
  }
  if (response.status !== 200) {
    throw new Error(`the snapshot URL answered HTTP ${response.status}`);
  }
  if (!isJpeg(response.body)) {
    throw new Error('the snapshot URL did not answer with a JPEG image');
  }
  if (response.body.length <= MAX_IMAGE_BYTES) {
    return response.body;
  }
  return checkImage(await shrinkJpeg(response.body, deps));
}

async function captureFromRtsp(config, channel, deps) {
  const args = [
    '-hide_banner',
    '-loglevel',
    'error',
    '-rtsp_transport',
    'tcp',
    '-i',
    buildRtspUrl(config, channel),
    ...jpegOutputArgs(SNAPSHOT_WIDTH, 8),
  ];
  const jpeg = await runFfmpeg(args, deps);
  if (jpeg.length > MAX_IMAGE_BYTES && isJpeg(jpeg)) {
    return checkImage(await shrinkJpeg(jpeg, deps));
  }
  return checkImage(jpeg);
}

/**
 * Capture one JPEG frame of a channel (≤ 150 KB).
 * @param {object} config normalized config
 * @param {number} channel 1-based channel number
 * @param {{ fetchImpl?: Function, spawnImpl?: Function }} deps test seams
 */
export async function captureSnapshot(config, channel, deps = {}) {
  if (!config.host) {
    throw new Error('the recorder address is not configured');
  }
  if (config.snapshot_url) {
    return captureFromUrl(config, channel, deps);
  }
  return captureFromRtsp(config, channel, deps);
}

/** SDK camera image format. */
export function toGladysImage(jpeg) {
  return `image/jpg;base64,${jpeg.toString('base64')}`;
}
