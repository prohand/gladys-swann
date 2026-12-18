// -----------------------------------------------------------------------------
// Device registry: the camera devices of the configured recorder, and the
// helpers that route a Gladys device back to its channel.
// -----------------------------------------------------------------------------

import { DEVICE_POLL_FREQUENCIES } from '@gladysassistant/integration-sdk';
import { buildCameraDevice, cameraIds } from './camera.js';

// Scene triggers the integration fires (checked against the manifest).
export const MOTION_DETECTED_TRIGGER = 'motion_detected';
export const CONNECTION_CHANGED_TRIGGER = 'camera_connection_changed';
export const SCENE_TRIGGER_KEYS = [MOTION_DETECTED_TRIGGER, CONNECTION_CHANGED_TRIGGER];

/** Discovery payload: one camera per channel (none before the setup). */
export function buildDiscoveredDevices(gladys, recorder) {
  if (!recorder) {
    return [];
  }
  return recorder.channelNumbers().map((channel) => buildCameraDevice(gladys, recorder, channel));
}

/** Channel of a camera device external_id, or null when it is not ours. */
export function channelOfDevice(gladys, recorder, externalId) {
  if (!recorder) {
    return null;
  }
  return (
    recorder
      .channelNumbers()
      .find((channel) => cameraIds(gladys, recorder.recorderId, channel).device === externalId) ??
    null
  );
}

// Gladys' poll ticks drift by a few milliseconds: a read due within the next
// half-minute runs now, so a 300 s interval does not slip to 360 s.
const POLL_TOLERANCE_MS = DEVICE_POLL_FREQUENCIES.EVERY_MINUTES / 2;

/**
 * `onPoll` pacing: Gladys polls the cameras once a minute, the snapshot
 * interval the user chose (`poll_frequency`, seconds) is applied by skipping
 * the polls in between. `isDue` says whether the device must be read now,
 * `done` records a successful read.
 */
export function createPoller() {
  const lastReads = new Map();
  return {
    isDue(externalId, config) {
      const lastRead = lastReads.get(externalId);
      return (
        lastRead === undefined ||
        Date.now() - lastRead >= config.poll_frequency * 1000 - POLL_TOLERANCE_MS
      );
    },
    done(externalId) {
      lastReads.set(externalId, Date.now());
    },
  };
}
