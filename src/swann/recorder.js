// -----------------------------------------------------------------------------
// One Swann recorder (NVR/DVR) or standalone IP camera, and its channels.
//
// Holds what the integration knows about each channel — reachable or not,
// motion or not, last snapshot — and emits the CHANGES, which the Gladys side
// (src/integration.js) turns into states, camera images and scene events:
//   - 'reachability' (channel, reachable, previous)  a snapshot succeeded /
//                    failed (previous: null on the first check)
//   - 'motion'       (channel, motion)     an ONVIF motion event changed
//   - 'image'        (channel, jpeg)       a new snapshot was captured
// -----------------------------------------------------------------------------

import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { createLogger } from '@gladysassistant/integration-sdk';
import { OnvifClient, parseMotionEvents } from './onvif.js';
import { captureSnapshot } from './snapshot.js';

const logger = createLogger({ name: 'recorder' });

// PullPoint subscription: lifetime asked to the device, renewed well before.
const SUBSCRIPTION_SECONDS = 120;
const RENEW_AFTER_MS = 60_000;
// How long one PullMessages waits on the device for an event.
const PULL_TIMEOUT_SECONDS = 10;
// Reconnection delays of the event loop after a failure.
const RETRY_MIN_MS = 5_000;
const RETRY_MAX_MS = 300_000;
// Snapshots captured at the same time on one recorder.
const CAPTURE_CONCURRENCY = 4;

/** Id usable in an external id: lowercase letters, digits and dashes. */
export function sanitizeId(text) {
  return String(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export class SwannRecorder extends EventEmitter {
  /**
   * @param {object} config normalized config
   * @param {{ store: object, fetchImpl?: Function, spawnImpl?: Function,
   *   sleepImpl?: Function }} deps
   */
  constructor(config, deps) {
    super();
    this.config = config;
    this.deps = deps;
    this.sleep = deps.sleepImpl ?? sleep;
    this.onvif = new OnvifClient({
      host: config.host,
      port: config.onvif_port,
      username: config.username,
      password: config.password,
      fetchImpl: deps.fetchImpl,
    });
    this.info = null;
    this.onvifAvailable = false;
    this.onvifError = null;
    this.videoSources = [];
    this.recorderId = null;
    this.channelCount = 0;
    this.channels = new Map();
    this.abort = new AbortController();
    this.motionLoop = null;
  }

  /**
   * Read the identity and the channels of the recorder. Never throws on an
   * unreachable ONVIF service: the cameras still work through RTSP or the
   * snapshot URL, only the motion events need ONVIF.
   */
  async initialize() {
    try {
      await this.onvif.syncClock().catch(() => {});
      await this.onvif.getCapabilities();
      this.info = await this.onvif.getDeviceInformation();
      this.videoSources = await this.onvif.getVideoSources().catch(() => []);
      this.onvifAvailable = true;
    } catch (err) {
      this.onvifError = err;
      logger.warn(`ONVIF is not available on ${this.config.host}: ${err.message}`);
    }

    const store = this.deps.store;
    let recorderId = await store.getRecorderId(this.config.host);
    if (!recorderId) {
      // The serial number survives an address change; the address is the
      // fallback of the recorders without ONVIF. Remembered either way.
      recorderId = sanitizeId(this.info?.serial ?? '') || sanitizeId(this.config.host);
      await store.setRecorderId(this.config.host, recorderId);
    }
    this.recorderId = recorderId;

    this.channelCount = this.config.channels || this.videoSources.length || 1;
    for (let channel = 1; channel <= this.channelCount; channel += 1) {
      this.channels.set(channel, {
        reachable: null,
        motion: false,
        lastMotionAt: null,
        image: null,
        imageHash: null,
        imageAt: null,
      });
    }
    return this;
  }

  channelNumbers() {
    return [...this.channels.keys()];
  }

  channel(number) {
    return this.channels.get(number);
  }

  /** Channel of an ONVIF event source token, or null when unknown. */
  channelOfSource(token) {
    if (this.channelCount === 1) {
      return 1;
    }
    if (!token) {
      return null;
    }
    const index = this.videoSources.indexOf(token);
    if (index >= 0) {
      return index + 1;
    }
    // Tokens of the configurations differ from the sources' on some
    // firmwares, but they end with the channel number (`VideoSourceConfig_3`,
    // `00003`...); `0` means channel 1.
    const digits = token.match(/(\d+)\D*$/);
    if (!digits) {
      return null;
    }
    const number = Number(digits[1]);
    const channel = number === 0 ? 1 : number;
    return this.channels.has(channel) ? channel : null;
  }

  setReachable(channel, reachable) {
    const state = this.channels.get(channel);
    if (state && state.reachable !== reachable) {
      const previous = state.reachable;
      state.reachable = reachable;
      this.emit('reachability', channel, reachable, previous);
    }
  }

  setMotion(channel, motion) {
    const state = this.channels.get(channel);
    if (!state || state.motion === motion) {
      return;
    }
    state.motion = motion;
    if (motion) {
      state.lastMotionAt = new Date();
    }
    this.emit('motion', channel, motion);
  }

  /** Capture a fresh JPEG of a channel; updates its reachability. */
  async capture(channel) {
    const state = this.channels.get(channel);
    if (!state) {
      throw new Error(`Unknown channel ${channel}`);
    }
    let jpeg;
    try {
      jpeg = await captureSnapshot(this.config, channel, this.deps);
    } catch (err) {
      this.setReachable(channel, false);
      throw err;
    }
    state.image = jpeg;
    state.imageHash = createHash('sha1').update(jpeg).digest('hex').slice(0, 12);
    state.imageAt = new Date();
    this.setReachable(channel, true);
    this.emit('image', channel, jpeg);
    return jpeg;
  }

  /** Capture every channel; resolves the number of reachable ones. */
  async captureAll() {
    const queue = this.channelNumbers();
    let online = 0;
    const worker = async () => {
      while (queue.length > 0) {
        const channel = queue.shift();
        try {
          await this.capture(channel);
          online += 1;
        } catch (err) {
          logger.warn(`Channel ${channel}: snapshot failed (${err.message})`);
        }
      }
    };
    await Promise.all(Array.from({ length: CAPTURE_CONCURRENCY }, worker));
    return online;
  }

  handleEvents(xml) {
    for (const { source, motion } of parseMotionEvents(xml)) {
      const channel = this.channelOfSource(source);
      if (channel === null) {
        logger.debug(`Motion event for an unknown source ${source}`);
        continue;
      }
      this.setMotion(channel, motion);
    }
  }

  /** Start listening to the ONVIF motion events (PullPoint), for life. */
  startMotionEvents() {
    if (this.motionLoop) {
      return this.motionLoop;
    }
    this.motionLoop = this.runMotionLoop().catch((err) => {
      logger.error('Motion event loop stopped', err);
    });
    return this.motionLoop;
  }

  async runMotionLoop() {
    const { signal } = this.abort;
    let retryDelay = RETRY_MIN_MS;
    while (!signal.aborted) {
      let address = null;
      try {
        address = await this.onvif.createPullPoint(SUBSCRIPTION_SECONDS);
        logger.info('Listening to the ONVIF motion events');
        retryDelay = RETRY_MIN_MS;
        let renewedAt = Date.now();
        while (!signal.aborted) {
          const xml = await this.onvif.pullMessages(address, {
            timeoutSeconds: PULL_TIMEOUT_SECONDS,
            signal,
          });
          this.handleEvents(xml);
          if (Date.now() - renewedAt >= RENEW_AFTER_MS) {
            await this.onvif.renew(address, SUBSCRIPTION_SECONDS);
            renewedAt = Date.now();
          }
        }
      } catch (err) {
        if (signal.aborted) {
          break;
        }
        logger.warn(`ONVIF events interrupted (${err.message}), retrying...`);
        // A lost subscription loses the "motion ended" event too.
        for (const channel of this.channelNumbers()) {
          this.setMotion(channel, false);
        }
        await this.sleep(retryDelay, undefined, { signal }).catch(() => {});
        retryDelay = Math.min(retryDelay * 2, RETRY_MAX_MS);
      } finally {
        if (address && signal.aborted) {
          await this.onvif.unsubscribe(address).catch(() => {});
        }
      }
    }
  }

  /** Stop the event loop and release the subscription. */
  async stop() {
    this.abort.abort();
    this.removeAllListeners();
    await this.motionLoop;
  }
}
