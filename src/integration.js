// -----------------------------------------------------------------------------
// The integration: wires the SDK handlers to the Swann recorder.
//
// `setupIntegration(gladys, deps)` registers every handler (before connect())
// and returns the app object the scene actions and widgets act through. It
// takes the SDK client as an argument, so the tests drive it with the SDK's
// fake Gladys and inject fake network/ffmpeg seams in `deps`.
// -----------------------------------------------------------------------------

import { createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import {
  CONNECTION_CHANGED_TRIGGER,
  MOTION_DETECTED_TRIGGER,
  buildDiscoveredDevices,
  channelOfDevice,
  createPoller,
} from './devices/index.js';
import { FEATURE, cameraIds, displayName } from './devices/camera.js';
import { SCENE_ACTIONS } from './scenes.js';
import { WIDGETS, widgetImage } from './widgets.js';
import { SwannRecorder } from './swann/recorder.js';
import { toGladysImage } from './swann/snapshot.js';
import { createStore } from './store.js';
import { TEXTS, connectionReport, refreshedMessage } from './i18n.js';

const logger = createLogger({ name: 'swann' });

// publishCameraImage admits 12 images per minute per device: one every 5 s.
const MIN_IMAGE_INTERVAL_MS = 5_000;

/**
 * @param {import('@gladysassistant/integration-sdk').GladysIntegration} gladys
 * @param {{ store?: object, fetchImpl?: Function, spawnImpl?: Function,
 *   sleepImpl?: Function }} deps test seams (network, ffmpeg, /data)
 */
export function setupIntegration(gladys, deps = {}) {
  const store = deps.store ?? createStore();
  const poller = createPoller();
  const lastImagePublish = new Map();

  const app = {
    config: normalizeConfig(),
    recorder: null,
    // Settles once the snapshots of a (re)start are done (used by the tests).
    ready: Promise.resolve(),

    channelOf(externalId) {
      return channelOfDevice(gladys, app.recorder, externalId);
    },

    cameraName(channel) {
      return displayName(gladys, app.recorder.recorderId, channel);
    },

    refreshedMessage,

    /** Capture a channel and publish the image (5 s apart at least). */
    async captureAndPublish(channel) {
      const recorder = app.recorder;
      const jpeg = await recorder.capture(channel);
      const externalId = cameraIds(gladys, recorder.recorderId, channel).device;
      const last = lastImagePublish.get(externalId) ?? 0;
      if (Date.now() - last >= MIN_IMAGE_INTERVAL_MS) {
        lastImagePublish.set(externalId, Date.now());
        await gladys.publishCameraImage(externalId, toGladysImage(jpeg));
      }
      return jpeg;
    },

    /** Refresh every camera: `{ online, total }`. */
    async refreshAll() {
      const recorder = app.recorder;
      if (!recorder) {
        return { online: 0, total: 0 };
      }
      let online = 0;
      await Promise.all(
        recorder.channelNumbers().map(async (channel) => {
          try {
            await app.captureAndPublish(channel);
            online += 1;
          } catch (err) {
            logger.warn(`Channel ${channel}: snapshot failed (${err.message})`);
          }
        }),
      );
      await reportConnection(online);
      return { online, total: recorder.channelNumbers().length };
    },
  };

  function refreshWidgets() {
    for (const key of Object.keys(WIDGETS)) {
      gladys.requestWidgetRefresh(key);
    }
  }

  async function reportConnection(online) {
    if (online > 0) {
      await gladys.setConnectionStatus(true);
    } else {
      await gladys.setConnectionStatus(false, TEXTS.unreachable);
    }
  }

  // --- Recorder events → Gladys ---------------------------------------------
  function bindRecorder(recorder) {
    recorder.on('motion', (channel, motion) => {
      const ids = cameraIds(gladys, recorder.recorderId, channel);
      const publish = async () => {
        await gladys.publishChangedStates([
          { device_feature_external_id: ids.feature(FEATURE.MOTION), state: motion ? 1 : 0 },
        ]);
        if (motion) {
          // One event per 0 → 1 transition, never per frame (300 events/min).
          await gladys.publishSceneEvent(MOTION_DETECTED_TRIGGER, {
            camera: ids.device,
            channel,
            camera_name: app.cameraName(channel),
          });
          // A fresh image of what moved, for the dashboard and the scenes.
          await app.captureAndPublish(channel).catch((err) => {
            logger.warn(`Channel ${channel}: motion snapshot failed (${err.message})`);
          });
        }
        refreshWidgets();
      };
      publish().catch((err) => logger.error(`Motion publication failed (channel ${channel})`, err));
    });

    recorder.on('reachability', (channel, reachable, previous) => {
      const ids = cameraIds(gladys, recorder.recorderId, channel);
      refreshWidgets();
      // The first check of a start (unknown → online) is not a change worth
      // a scene; going offline from unknown is.
      if (reachable && previous === null) {
        return;
      }
      gladys
        .publishSceneEvent(CONNECTION_CHANGED_TRIGGER, {
          camera: ids.device,
          status: reachable ? 'online' : 'offline',
          channel,
          camera_name: app.cameraName(channel),
        })
        .catch((err) => logger.error('Connection event publication failed', err));
    });
  }

  // --- (Re)start on connection and config change -----------------------------
  async function start(rawConfig) {
    const previous = app.recorder;
    app.recorder = null;
    if (previous) {
      await previous.stop();
    }
    app.config = normalizeConfig(rawConfig);
    if (!app.config.host) {
      await gladys.publishDiscoveredDevices([]);
      await gladys.setConnectionStatus(false, TEXTS.notConfigured);
      return;
    }
    const recorder = new SwannRecorder(app.config, { ...deps, store });
    await recorder.initialize();
    bindRecorder(recorder);
    app.recorder = recorder;
    await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, recorder));
    if (app.config.motion_events && recorder.onvifAvailable) {
      recorder.startMotionEvents();
    }
    // The first snapshots run in the background: a recorder with many
    // channels must not hold the connection handler.
    app.ready = app.refreshAll().catch((err) => logger.error('Initial refresh failed', err));
    refreshWidgets();
  }

  // Starts run one after the other: a config saved while the connection
  // handler is still starting must not leave two recorders running.
  let starting = Promise.resolve();
  function safeStart(rawConfig) {
    starting = starting.then(async () => {
      try {
        await start(rawConfig);
      } catch (err) {
        logger.error('Start failed', err);
        await gladys.setConnectionStatus(false, TEXTS.initFailed).catch(() => {});
      }
    });
    return starting;
  }

  // --- SDK handlers -----------------------------------------------------------
  gladys.onScanRequest(async () => {
    await gladys.publishDiscoveredDevices(buildDiscoveredDevices(gladys, app.recorder));
  });

  // Fresh image on demand: dashboard live view, chat "show me the camera".
  gladys.onGetImage(async (device) => {
    const channel = app.channelOf(device.external_id);
    if (channel === null) {
      throw new Error(`Unknown Swann camera: ${device.external_id}`);
    }
    return toGladysImage(await app.recorder.capture(channel));
  });

  // Periodic snapshot, at the interval of the config.
  gladys.onPoll(async (device) => {
    const channel = app.channelOf(device.external_id);
    if (channel === null || !poller.isDue(device.external_id, app.config)) {
      return;
    }
    try {
      await app.captureAndPublish(channel);
      poller.done(device.external_id);
    } catch (err) {
      // Reachability already reported (scene event, widget): retried next poll.
      logger.warn(`Channel ${channel}: snapshot failed (${err.message})`);
    }
  });

  gladys.onAction('test_connection', async () => {
    if (!app.recorder) {
      return TEXTS.notConfigured;
    }
    let snapshotError = null;
    try {
      await app.captureAndPublish(1);
    } catch (err) {
      snapshotError = err.message;
    }
    return connectionReport({ recorder: app.recorder, snapshotError });
  });

  for (const [key, handler] of Object.entries(SCENE_ACTIONS)) {
    gladys.onSceneAction(key, (fields) => handler(app, { fields }));
  }

  for (const [key, widget] of Object.entries(WIDGETS)) {
    gladys.onWidgetGet(key, (request) => widget.get(app, request));
    gladys.onWidgetAction(key, (actionKey, params, { settings }) =>
      widget.action(app, { actionKey, params, settings }),
    );
  }
  gladys.onWidgetGetImage(async (key) => widgetImage(app, key));

  gladys.onConfigUpdated(async (newConfig) => {
    logger.info('Configuration updated');
    await safeStart(newConfig);
  });

  // Nobody awaits this listener: an error escaping it would stop the container.
  // When Gladys refuses the read, the SDK still holds the configuration it read
  // just before emitting 'connected'.
  const onConnected = async () => {
    await safeStart(await gladys.getConfig().catch(() => gladys.config));
  };
  gladys.on('connected', () =>
    onConnected().catch((err) => logger.error(`Start failed: ${err.message}`)),
  );

  app.stop = async () => {
    await starting;
    const recorder = app.recorder;
    app.recorder = null;
    await recorder?.stop();
  };

  return app;
}
