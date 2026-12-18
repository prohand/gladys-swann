// -----------------------------------------------------------------------------
// Device type: SWANN CAMERA — one Gladys camera device per channel of the
// recorder (a standalone IP camera is a recorder with one channel).
//
// Features:
//   - image  (camera/image): the snapshots travel through the dedicated
//     camera channel (publishCameraImage / onGetImage), never publishState;
//   - motion (motion-sensor/binary): fed by the ONVIF motion events.
//
// External ids: `gladys.externalIds('camera', '<recorder id>-ch<n>')`, the
// recorder id being its serial number (or its address without ONVIF),
// remembered in /data so it never changes (see src/swann/recorder.js).
// -----------------------------------------------------------------------------

import {
  DEVICE_FEATURE_CATEGORIES,
  DEVICE_FEATURE_TYPES,
  DEVICE_POLL_FREQUENCIES,
} from '@gladysassistant/integration-sdk';

export const DEVICE_TYPE = 'camera';

export const FEATURE = { IMAGE: 'image', MOTION: 'motion' };

export function platformId(recorderId, channel) {
  return `${recorderId}-ch${channel}`;
}

export function cameraIds(gladys, recorderId, channel) {
  return gladys.externalIds(DEVICE_TYPE, platformId(recorderId, channel));
}

/** Default name of a channel's camera (the user renames it in Gladys). */
export function cameraName(channel) {
  return `Swann CH${channel}`;
}

/** Name of a channel's camera: the one the user gave in Gladys, if any. */
export function displayName(gladys, recorderId, channel) {
  const externalId = cameraIds(gladys, recorderId, channel).device;
  const created = (gladys.devices ?? []).find((device) => device.external_id === externalId);
  return created?.name || cameraName(channel);
}

export function buildCameraDevice(gladys, recorder, channel) {
  const ids = cameraIds(gladys, recorder.recorderId, channel);
  return {
    name: cameraName(channel),
    external_id: ids.device,
    // Gladys polls once a minute; the snapshot interval of the config is
    // applied by skipping polls (see createPoller in ./index.js).
    should_poll: true,
    poll_frequency: DEVICE_POLL_FREQUENCIES.EVERY_MINUTES,
    features: [
      {
        name: 'Image',
        external_id: ids.feature(FEATURE.IMAGE),
        category: DEVICE_FEATURE_CATEGORIES.CAMERA,
        type: DEVICE_FEATURE_TYPES.CAMERA.IMAGE,
        // No range for an image, but Gladys still requires min and max.
        min: 0,
        max: 0,
        read_only: true,
        has_feedback: false,
        keep_history: false,
      },
      {
        name: 'Motion',
        external_id: ids.feature(FEATURE.MOTION),
        category: DEVICE_FEATURE_CATEGORIES.MOTION_SENSOR,
        type: DEVICE_FEATURE_TYPES.SENSOR.BINARY,
        min: 0,
        max: 1,
        read_only: true,
        has_feedback: false,
        keep_history: true,
      },
    ],
  };
}
