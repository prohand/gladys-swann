import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  OnvifClient,
  parseCapabilities,
  parseDeviceInformation,
  parseMotionEvents,
  parseSubscriptionAddress,
  parseSystemDateTime,
  parseVideoSources,
} from '../src/swann/onvif.js';
import { ONVIF_XML, createFakeRecorder, motionMessage, pullMessagesXml } from './helpers.js';

test('the ONVIF answers are parsed whatever their namespace prefixes', () => {
  assert.equal(parseSystemDateTime(ONVIF_XML.dateTime), Date.UTC(2026, 11, 18, 10, 0, 0));
  assert.deepEqual(parseCapabilities(ONVIF_XML.capabilities), {
    device: 'http://10.0.0.9/onvif/device_service',
    media: 'http://10.0.0.9/onvif/Media',
    events: 'http://10.0.0.9/onvif/Events',
  });
  assert.deepEqual(parseDeviceInformation(ONVIF_XML.deviceInformation('AB&amp;12')), {
    manufacturer: 'Swann',
    model: 'NVR-8580',
    firmware: 'V4.0',
    serial: 'AB&12',
  });
  assert.deepEqual(parseVideoSources(ONVIF_XML.videoSources(['V1', 'V2', 'V3'])), [
    'V1',
    'V2',
    'V3',
  ]);
  assert.equal(
    parseSubscriptionAddress(ONVIF_XML.pullPoint),
    'http://10.0.0.9/onvif/Subscription?Idx=7',
  );
});

test('parseMotionEvents reads the cell motion and motion alarm topics', () => {
  const xml = pullMessagesXml([
    motionMessage({ source: 'VideoSource_2', value: 'true' }),
    motionMessage({
      topic: 'tns1:VideoSource/MotionAlarm',
      sourceName: 'Source',
      source: 'VideoSource_1',
      name: 'State',
      value: 'false',
    }),
    // Not a motion topic: ignored.
    motionMessage({ topic: 'tns1:Device/Trigger/DigitalInput', source: 'x', value: 'true' }),
  ]);
  assert.deepEqual(parseMotionEvents(xml), [
    { source: 'VideoSource_2', motion: true },
    { source: 'VideoSource_1', motion: false },
  ]);
  assert.deepEqual(parseMotionEvents(pullMessagesXml([])), []);
});

test('requests carry a WS-UsernameToken digest built on the device clock', async () => {
  const recorder = createFakeRecorder();
  const client = new OnvifClient({
    host: '192.168.1.50',
    port: 80,
    username: 'admin',
    password: 'secret',
    fetchImpl: recorder.fetchImpl,
  });
  await client.syncClock();
  assert.ok(Number.isFinite(client.clockOffsetMs));
  const info = await client.getDeviceInformation();
  assert.equal(info.serial, 'SN-0042-ABC');

  const body = recorder.requests.at(-1).body;
  assert.doesNotMatch(body, /secret/, 'the password never travels in clear');
  const nonce = Buffer.from(body.match(/<Nonce[^>]*>([^<]+)</)[1], 'base64');
  const created = body.match(/<Created[^>]*>([^<]+)</)[1];
  const digest = body.match(/<Password[^>]*>([^<]+)</)[1];
  const expected = createHash('sha1')
    .update(Buffer.concat([nonce, Buffer.from(created), Buffer.from('secret')]))
    .digest('base64');
  assert.equal(digest, expected);
  // The token is dated on the device clock (2026-12-18T10:00:00Z in the fake).
  assert.match(created, /^2026-12-18T10:00:0\dZ$/);
});

test('service addresses are rebased on the configured host and port', async () => {
  const recorder = createFakeRecorder({ pulls: [pullMessagesXml([])] });
  const client = new OnvifClient({
    host: 'nvr.local',
    port: 8000,
    username: 'admin',
    password: 'pw',
    fetchImpl: recorder.fetchImpl,
  });
  const services = await client.getCapabilities();
  assert.equal(services.events, 'http://nvr.local:8000/onvif/Events');
  const address = await client.createPullPoint(120);
  assert.equal(address, 'http://nvr.local:8000/onvif/Subscription?Idx=7');
  await client.pullMessages(address, { timeoutSeconds: 1 });
  const pull = recorder.requests.find((request) => request.body.includes('<PullMessages'));
  assert.equal(pull.url, address);
  assert.match(pull.body, /PullPointSubscription\/PullMessagesRequest/);
  assert.match(
    pull.body,
    /<a:To s:mustUnderstand="1">http:\/\/nvr.local:8000\/onvif\/Subscription\?Idx=7</,
  );
});

test('a SOAP fault becomes an error, an authorization fault says so', async () => {
  const fetchImpl = async () =>
    new Response(ONVIF_XML.fault, {
      status: 400,
      headers: { 'Content-Type': 'application/soap+xml' },
    });
  const client = new OnvifClient({ host: 'h', port: 80, username: 'u', password: 'p', fetchImpl });
  await assert.rejects(client.getDeviceInformation(), /refused the username or password/);
});
