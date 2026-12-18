// -----------------------------------------------------------------------------
// Dashboard widgets (manifest `widgets`), registered by src/integration.js
// with `gladys.onWidgetGet` / `onWidgetAction` / `onWidgetGetImage`.
//
// `cameras_overview`: how many cameras answer, which ones see motion, the
// last image of one camera, the state of every channel, and a button that
// refreshes the images. The content is declarative (no HTML): the core
// renders it with its theme and picks the language of every text object.
// -----------------------------------------------------------------------------

import { createLogger, WIDGET_COLORS } from '@gladysassistant/integration-sdk';
import { TEXTS } from './i18n.js';

const logger = createLogger({ name: 'widgets' });

export const CAMERAS_OVERVIEW_WIDGET = 'cameras_overview';

const ACTIONS = { REFRESH: 'refresh' };

// The status component lists 10 rows at most.
const MAX_STATUS_ROWS = 10;

// Image keys: `snapshot-<channel>-<hash>` — the core caches an image one hour
// by key, so the key changes with the bytes.
const IMAGE_KEY = /^snapshot-(\d+)-([a-f0-9]+)$/;

export function imageKey(channel, hash) {
  return `snapshot-${channel}-${hash}`;
}

function channelStatus(state) {
  if (state.reachable === false) {
    return { value: TEXTS.offline, color: WIDGET_COLORS.DANGER };
  }
  if (state.motion) {
    return { value: TEXTS.motion, color: WIDGET_COLORS.WARNING };
  }
  if (state.reachable === true) {
    return { value: TEXTS.online, color: WIDGET_COLORS.SUCCESS };
  }
  return { value: TEXTS.unknown, color: WIDGET_COLORS.NEUTRAL };
}

/**
 * Camera whose image the widget shows: the one picked in the widget
 * settings, else the last one that saw motion, else the first with an image.
 */
function pickImageChannel(app, recorder, settings) {
  const chosen = settings?.camera ? app.channelOf(settings.camera) : null;
  if (chosen !== null) {
    return chosen;
  }
  const withImage = recorder.channelNumbers().filter((channel) => recorder.channel(channel).image);
  const byMotion = withImage
    .filter((channel) => recorder.channel(channel).lastMotionAt)
    .sort((a, b) => recorder.channel(b).lastMotionAt - recorder.channel(a).lastMotionAt);
  return byMotion[0] ?? withImage[0] ?? null;
}

export const WIDGETS = {
  [CAMERAS_OVERVIEW_WIDGET]: {
    async get(app, { settings }) {
      logger.debug(`onWidgetGet <- ${CAMERAS_OVERVIEW_WIDGET}`);
      const recorder = app.recorder;
      if (!recorder) {
        return { components: [{ type: 'text', text: TEXTS.notConfigured }] };
      }
      const channels = recorder.channelNumbers();
      const states = channels.map((channel) => recorder.channel(channel));
      const online = states.filter((state) => state.reachable === true).length;
      const inMotion = states.filter((state) => state.motion).length;
      const imageChannel = pickImageChannel(app, recorder, settings);
      const imageState = imageChannel !== null ? recorder.channel(imageChannel) : null;

      const components = [
        {
          type: 'value',
          label: TEXTS.camerasOnline,
          icon: 'video',
          value: `${online}/${channels.length}`,
          color: online === channels.length ? WIDGET_COLORS.SUCCESS : WIDGET_COLORS.WARNING,
        },
        {
          type: 'value',
          label: TEXTS.motionNow,
          icon: 'activity',
          value: inMotion,
          color: inMotion > 0 ? WIDGET_COLORS.WARNING : WIDGET_COLORS.NEUTRAL,
        },
      ];
      if (imageState?.image) {
        components.push({
          type: 'image',
          key: imageKey(imageChannel, imageState.imageHash),
          alt: app.cameraName(imageChannel),
          fit: 'contain',
        });
        components.push({
          type: 'text',
          variant: 'caption',
          text: {
            en: `${TEXTS.lastImage.en}: ${app.cameraName(imageChannel)}`,
            fr: `${TEXTS.lastImage.fr} : ${app.cameraName(imageChannel)}`,
            de: `${TEXTS.lastImage.de}: ${app.cameraName(imageChannel)}`,
            es: `${TEXTS.lastImage.es}: ${app.cameraName(imageChannel)}`,
          },
        });
      } else {
        components.push({ type: 'text', variant: 'caption', text: TEXTS.noImage });
      }
      components.push({
        type: 'status',
        items: channels.slice(0, MAX_STATUS_ROWS).map((channel) => ({
          label: app.cameraName(channel).slice(0, 40),
          icon: 'camera',
          ...channelStatus(recorder.channel(channel)),
        })),
      });
      components.push({
        type: 'button',
        label: TEXTS.refresh,
        icon: 'refresh-cw',
        style: 'secondary',
        action: { key: ACTIONS.REFRESH },
      });
      // The states change on events: src/integration.js nudges the widget,
      // the TTL is only a safety net.
      return { ttl_seconds: 120, components };
    },

    async action(app, { actionKey }) {
      logger.info(`onWidgetAction <- ${CAMERAS_OVERVIEW_WIDGET}.${actionKey}`);
      if (actionKey !== ACTIONS.REFRESH) {
        throw new Error(`Unknown widget action: ${actionKey}`);
      }
      const { online, total } = await app.refreshAll();
      return app.refreshedMessage(online, total);
    },
  },
};

/** Raw base64 of a snapshot image key (onWidgetGetImage). */
export function widgetImage(app, key) {
  const match = IMAGE_KEY.exec(key);
  const state = match ? app.recorder?.channel(Number(match[1])) : null;
  if (!state?.image || state.imageHash !== match[2]) {
    throw new Error(`Image no longer available: ${key}`);
  }
  return state.image.toString('base64');
}
