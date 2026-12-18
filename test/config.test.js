import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeConfig, DEFAULT_CONFIG, fillTemplate } from '../src/config.js';

test('normalizeConfig returns the defaults when called with no argument', () => {
  assert.deepEqual(normalizeConfig(), DEFAULT_CONFIG);
});

test('normalizeConfig keeps user values and trims the address', () => {
  const config = normalizeConfig({ host: ' 192.168.1.50 ', username: 'viewer', password: 'p@ss' });
  assert.equal(config.host, '192.168.1.50');
  assert.equal(config.username, 'viewer');
  assert.equal(config.password, 'p@ss');
});

test('normalizeConfig coerces and bounds the numbers coming from a form', () => {
  const config = normalizeConfig({
    channels: '8',
    rtsp_port: '10554',
    onvif_port: '8000',
    poll_frequency: '600',
  });
  assert.equal(config.channels, 8);
  assert.equal(config.rtsp_port, 10554);
  assert.equal(config.onvif_port, 8000);
  assert.equal(config.poll_frequency, 600);
  assert.equal(normalizeConfig({ channels: 99 }).channels, 32);
  assert.equal(normalizeConfig({ poll_frequency: 5 }).poll_frequency, 60);
  assert.equal(normalizeConfig({ rtsp_port: 'abc' }).rtsp_port, DEFAULT_CONFIG.rtsp_port);
});

test('normalizeConfig only disables the motion events on an explicit false', () => {
  assert.equal(normalizeConfig().motion_events, true);
  assert.equal(normalizeConfig({ motion_events: false }).motion_events, false);
  assert.equal(normalizeConfig({ motion_events: 'false' }).motion_events, false);
  assert.equal(normalizeConfig({ motion_events: null }).motion_events, true);
});

test('normalizeConfig adds the leading slash of the RTSP path and restores an empty one', () => {
  assert.equal(normalizeConfig({ rtsp_path: 'ch{channel2}/0' }).rtsp_path, '/ch{channel2}/0');
  assert.equal(normalizeConfig({ rtsp_path: '  ' }).rtsp_path, DEFAULT_CONFIG.rtsp_path);
});

test('fillTemplate fills the channel and host placeholders', () => {
  assert.equal(fillTemplate('/ch{channel2}/1', { host: 'h', channel: 3 }), '/ch03/1');
  assert.equal(
    fillTemplate('http://{host}/ISAPI/Streaming/channels/{channel}01/picture', {
      host: '10.0.0.2',
      channel: 12,
    }),
    'http://10.0.0.2/ISAPI/Streaming/channels/1201/picture',
  );
});
