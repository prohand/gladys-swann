// -----------------------------------------------------------------------------
// Integration configuration.
//
// Filled in by the user in Gladys from the `config_schema` of
// `gladys-assistant-integration.json`. This module provides the defaults and
// normalizes the received object (form values may arrive as strings), so the
// rest of the code never deals with `undefined`.
// -----------------------------------------------------------------------------

// Defaults: they MUST stay consistent with the `default` values declared in the
// `config_schema` of the manifest (test/manifest.test.js checks it).
export const DEFAULT_CONFIG = {
  host: '',
  username: 'admin',
  password: '',
  // 0 = ask the recorder through ONVIF how many video inputs it has.
  channels: 0,
  rtsp_port: 554,
  // Swann recorders serve `/ch01/0` (main stream) and `/ch01/1` (sub stream):
  // the sub stream is lighter, a snapshot fits the 150 KB image budget.
  rtsp_path: '/ch{channel2}/1',
  onvif_port: 80,
  motion_events: true,
  snapshot_url: '',
  // Seconds between two periodic snapshots of every camera.
  poll_frequency: 60,
};

const MAX_CHANNELS = 32;

function toInteger(value, fallback, min, max) {
  const number = Math.round(Number(value));
  if (!Number.isFinite(number)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, number));
}

/**
 * Merge the user config with the defaults, with the types forced.
 * @param {Record<string, unknown>} raw config returned by the SDK
 */
export function normalizeConfig(raw = {}) {
  const value = (key) => raw[key] ?? DEFAULT_CONFIG[key];
  const rtspPath = String(value('rtsp_path')).trim() || DEFAULT_CONFIG.rtsp_path;
  return {
    host: String(value('host')).trim(),
    username: String(value('username')),
    password: String(value('password')),
    channels: toInteger(value('channels'), DEFAULT_CONFIG.channels, 0, MAX_CHANNELS),
    rtsp_port: toInteger(value('rtsp_port'), DEFAULT_CONFIG.rtsp_port, 1, 65535),
    rtsp_path: rtspPath.startsWith('/') ? rtspPath : `/${rtspPath}`,
    onvif_port: toInteger(value('onvif_port'), DEFAULT_CONFIG.onvif_port, 1, 65535),
    // A boolean from the form; anything but an explicit false keeps it on.
    motion_events: value('motion_events') !== false && value('motion_events') !== 'false',
    snapshot_url: String(value('snapshot_url')).trim(),
    poll_frequency: toInteger(value('poll_frequency'), DEFAULT_CONFIG.poll_frequency, 60, 3600),
  };
}

/**
 * Fill the placeholders of an RTSP path or a snapshot URL template for one
 * channel: `{channel}` (1, 2...), `{channel2}` (01, 02...) and `{host}`.
 */
export function fillTemplate(template, { host, channel }) {
  return template
    .replaceAll('{host}', host)
    .replaceAll('{channel2}', String(channel).padStart(2, '0'))
    .replaceAll('{channel}', String(channel));
}
