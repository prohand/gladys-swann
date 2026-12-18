// -----------------------------------------------------------------------------
// Test doubles: a fake Swann recorder behind an injected `fetch` (ONVIF SOAP
// answers, HTTP snapshot endpoint) and a fake `ffmpeg` process. No network,
// no binary: the tests never leave the process.
// -----------------------------------------------------------------------------

import { EventEmitter } from 'node:events';

// A tiny valid JPEG (1×1 pixel).
export const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRof' +
    'Hh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwh' +
    'MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAAR' +
    'CAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAA' +
    'AgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkK' +
    'FhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWG' +
    'h4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl' +
    '5ufo6erx8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCwooor8/P3E//Z',
  'base64',
);

const envelope = (body) =>
  '<?xml version="1.0" encoding="UTF-8"?>' +
  '<env:Envelope xmlns:env="http://www.w3.org/2003/05/soap-envelope" xmlns:tt="http://www.onvif.org/ver10/schema" ' +
  'xmlns:tds="http://www.onvif.org/ver10/device/wsdl" xmlns:trt="http://www.onvif.org/ver10/media/wsdl" ' +
  'xmlns:tev="http://www.onvif.org/ver10/events/wsdl" xmlns:wsnt="http://docs.oasis-open.org/wsn/b-2" ' +
  'xmlns:wsa5="http://www.w3.org/2005/08/addressing">' +
  `<env:Body>${body}</env:Body></env:Envelope>`;

export const ONVIF_XML = {
  dateTime: envelope(
    '<tds:GetSystemDateAndTimeResponse><tds:SystemDateAndTime><tt:UTCDateTime>' +
      '<tt:Time><tt:Hour>10</tt:Hour><tt:Minute>0</tt:Minute><tt:Second>0</tt:Second></tt:Time>' +
      '<tt:Date><tt:Year>2026</tt:Year><tt:Month>12</tt:Month><tt:Day>18</tt:Day></tt:Date>' +
      '</tt:UTCDateTime></tds:SystemDateAndTime></tds:GetSystemDateAndTimeResponse>',
  ),
  capabilities: envelope(
    '<tds:GetCapabilitiesResponse><tds:Capabilities>' +
      '<tt:Device><tt:XAddr>http://10.0.0.9/onvif/device_service</tt:XAddr></tt:Device>' +
      '<tt:Events><tt:XAddr>http://10.0.0.9/onvif/Events</tt:XAddr><tt:WSPullPointSupport>true</tt:WSPullPointSupport></tt:Events>' +
      '<tt:Media><tt:XAddr>http://10.0.0.9/onvif/Media</tt:XAddr></tt:Media>' +
      '</tds:Capabilities></tds:GetCapabilitiesResponse>',
  ),
  deviceInformation: (serial) =>
    envelope(
      '<tds:GetDeviceInformationResponse><tds:Manufacturer>Swann</tds:Manufacturer>' +
        '<tds:Model>NVR-8580</tds:Model><tds:FirmwareVersion>V4.0</tds:FirmwareVersion>' +
        `<tds:SerialNumber>${serial}</tds:SerialNumber><tds:HardwareId>88</tds:HardwareId>` +
        '</tds:GetDeviceInformationResponse>',
    ),
  videoSources: (tokens) =>
    envelope(
      `<trt:GetVideoSourcesResponse>${tokens
        .map(
          (token) =>
            `<trt:VideoSources token="${token}"><tt:Framerate>25</tt:Framerate></trt:VideoSources>`,
        )
        .join('')}</trt:GetVideoSourcesResponse>`,
    ),
  pullPoint: envelope(
    '<tev:CreatePullPointSubscriptionResponse><tev:SubscriptionReference>' +
      '<wsa5:Address>http://10.0.0.9/onvif/Subscription?Idx=7</wsa5:Address>' +
      '</tev:SubscriptionReference></tev:CreatePullPointSubscriptionResponse>',
  ),
  empty: envelope(''),
  fault: envelope(
    '<env:Fault><env:Code><env:Value>env:Sender</env:Value></env:Code>' +
      '<env:Reason><env:Text xml:lang="en">Sender not Authorized</env:Text></env:Reason></env:Fault>',
  ),
};

/** One ONVIF motion notification. */
export function motionMessage({
  topic = 'tns1:RuleEngine/CellMotionDetector/Motion',
  sourceName = 'VideoSourceConfigurationToken',
  source,
  name = 'IsMotion',
  value,
}) {
  return (
    `<wsnt:NotificationMessage><wsnt:Topic Dialect="http://www.onvif.org/ver10/tev/topicExpression/ConcreteSet">${topic}</wsnt:Topic>` +
    '<wsnt:Message><tt:Message UtcTime="2026-12-18T10:00:00Z" PropertyOperation="Changed">' +
    `<tt:Source><tt:SimpleItem Name="${sourceName}" Value="${source}"/><tt:SimpleItem Name="Rule" Value="MyMotionDetectorRule"/></tt:Source>` +
    '<tt:Key></tt:Key>' +
    `<tt:Data><tt:SimpleItem Name="${name}" Value="${value}"/></tt:Data>` +
    '</tt:Message></wsnt:Message></wsnt:NotificationMessage>'
  );
}

export function pullMessagesXml(messages) {
  return envelope(
    '<tev:PullMessagesResponse><tev:CurrentTime>2026-12-18T10:00:00Z</tev:CurrentTime>' +
      `<tev:TerminationTime>2026-12-18T10:02:00Z</tev:TerminationTime>${messages.join('')}` +
      '</tev:PullMessagesResponse>',
  );
}

function waitForAbort(signal) {
  return new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    if (signal?.aborted) {
      abort();
    } else {
      signal?.addEventListener('abort', abort, { once: true });
    }
  });
}

/**
 * Fake recorder. Options:
 *   onvif           false = every ONVIF request fails (connection refused)
 *   serial, sources identity and video inputs ONVIF reports
 *   pulls           array of PullMessages answers (XML), served in order;
 *                   once exhausted, a pull hangs until the request is aborted
 *   snapshot        { status, body, challenge } of the HTTP snapshot endpoint
 * `requests` records `{ url, method, body, headers }`.
 */
export function createFakeRecorder(options = {}) {
  const {
    onvif = true,
    serial = 'SN-0042-ABC',
    sources = ['VideoSource_1', 'VideoSource_2'],
    pulls = [],
    snapshot = { status: 200, body: JPEG },
  } = options;
  const requests = [];
  const pending = [...pulls];

  async function fetchImpl(url, init = {}) {
    const body = typeof init.body === 'string' ? init.body : '';
    requests.push({ url, method: init.method ?? 'GET', body, headers: init.headers ?? {} });
    if ((init.method ?? 'GET') === 'GET') {
      if (snapshot.challenge && !init.headers?.Authorization) {
        return new Response('', {
          status: 401,
          headers: { 'WWW-Authenticate': snapshot.challenge },
        });
      }
      return new Response(snapshot.body, {
        status: snapshot.status,
        headers: { 'Content-Type': 'image/jpeg' },
      });
    }
    if (!onvif) {
      throw new TypeError('fetch failed');
    }
    const answer = (xml, status = 200) =>
      new Response(xml, { status, headers: { 'Content-Type': 'application/soap+xml' } });
    if (body.includes('GetSystemDateAndTime')) return answer(ONVIF_XML.dateTime);
    if (body.includes('GetCapabilities')) return answer(ONVIF_XML.capabilities);
    if (body.includes('GetDeviceInformation')) return answer(ONVIF_XML.deviceInformation(serial));
    if (body.includes('GetVideoSources')) return answer(ONVIF_XML.videoSources(sources));
    if (body.includes('CreatePullPointSubscription')) return answer(ONVIF_XML.pullPoint);
    if (body.includes('<PullMessages')) {
      if (pending.length > 0) {
        return answer(pending.shift());
      }
      await waitForAbort(init.signal);
    }
    if (body.includes('<Renew') || body.includes('<Unsubscribe')) return answer(ONVIF_XML.empty);
    return answer(ONVIF_XML.fault, 400);
  }

  return { fetchImpl, requests };
}

/**
 * Fake `spawn('ffmpeg', ...)`: answers `output` on stdout and exits 0, or
 * fails with `error` (an `{ code: 'ENOENT' }` error mimics a missing binary)
 * or a non-zero `exitCode`. `calls` records the arguments.
 */
export function createFakeFfmpeg({ output = JPEG, error, exitCode = 0, stderr = '' } = {}) {
  const calls = [];
  function spawnImpl(command, args) {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    const input = [];
    child.stdin = {
      on() {},
      end(chunk) {
        if (chunk) input.push(chunk);
      },
    };
    child.kill = () => {};
    calls.push({ command, args, input });
    setImmediate(() => {
      if (error) {
        child.emit('error', error);
        return;
      }
      if (exitCode === 0) {
        child.stdout.emit('data', typeof output === 'function' ? output(calls.length) : output);
      } else {
        child.stderr.emit('data', Buffer.from(stderr));
      }
      child.emit('close', exitCode);
    });
    return child;
  }
  return { spawnImpl, calls };
}

/** Let the pending promise callbacks and timers of the code under test run. */
export async function flush(times = 5) {
  for (let i = 0; i < times; i += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}
