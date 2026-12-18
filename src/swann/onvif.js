// -----------------------------------------------------------------------------
// ONVIF client (the standard Swann recorders and IP cameras speak on the LAN).
//
// Only what the integration needs: the device identity (serial number, the
// stable id of the recorder), its video inputs (the channels), and the
// motion events through a PullPoint subscription — no callback server, so it
// works from the sandboxed container.
//
// SOAP 1.2 over HTTP, WS-UsernameToken authentication (PasswordDigest), with
// the HTTP Digest retry of http.js for the devices that want it too. The XML
// answers are small and well known: a few namespace-agnostic regular
// expressions read them, no XML dependency.
// -----------------------------------------------------------------------------

import { createHash, randomBytes } from 'node:crypto';
import { httpRequest } from './http.js';

const NS = {
  device: 'http://www.onvif.org/ver10/device/wsdl',
  media: 'http://www.onvif.org/ver10/media/wsdl',
  events: 'http://www.onvif.org/ver10/events/wsdl',
  wsnt: 'http://docs.oasis-open.org/wsn/b-2',
};

const ACTIONS = {
  createPullPoint: `${NS.events}/EventPortType/CreatePullPointSubscriptionRequest`,
  pullMessages: `${NS.events}/PullPointSubscription/PullMessagesRequest`,
  renew: 'http://docs.oasis-open.org/wsn/bw-2/SubscriptionManager/RenewRequest',
  unsubscribe: 'http://docs.oasis-open.org/wsn/bw-2/SubscriptionManager/UnsubscribeRequest',
};

const REQUEST_TIMEOUT_MS = 8_000;

// --- XML helpers -------------------------------------------------------------

export function unescapeXml(text) {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

export function escapeXml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function elementRegex(localName, flags = 'i') {
  return new RegExp(
    `<(?:[\\w-]+:)?${localName}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:[\\w-]+:)?${localName}>)`,
    flags,
  );
}

/** Every `<prefix:localName ...>` element: `[{ attributes, inner }]`. */
export function findElements(xml, localName) {
  const regex = elementRegex(localName, 'gi');
  const found = [];
  let match;
  while ((match = regex.exec(xml)) !== null) {
    found.push({ attributes: match[1] ?? '', inner: match[2] ?? '' });
  }
  return found;
}

/** Text content of the first `localName` element, or `null`. */
export function textOf(xml, localName) {
  const match = xml.match(elementRegex(localName));
  return match && match[2] !== undefined ? unescapeXml(match[2].trim()) : null;
}

export function attributeOf(attributes, name) {
  const match = attributes.match(new RegExp(`\\b${name}="([^"]*)"`, 'i'));
  return match ? unescapeXml(match[1]) : null;
}

function simpleItems(xml) {
  const items = {};
  for (const { attributes } of findElements(xml, 'SimpleItem')) {
    const name = attributeOf(attributes, 'Name');
    if (name) {
      items[name] = attributeOf(attributes, 'Value');
    }
  }
  return items;
}

// --- Parsers of the answers (exported for the tests) --------------------------

/** UTC clock of the device from GetSystemDateAndTime, as a timestamp. */
export function parseSystemDateTime(xml) {
  const utc = findElements(xml, 'UTCDateTime')[0]?.inner;
  if (!utc) {
    return null;
  }
  const number = (name) => Number(textOf(utc, name));
  const timestamp = Date.UTC(
    number('Year'),
    number('Month') - 1,
    number('Day'),
    number('Hour'),
    number('Minute'),
    number('Second'),
  );
  return Number.isFinite(timestamp) ? timestamp : null;
}

/** Service addresses (`XAddr`) of GetCapabilities, keyed by service. */
export function parseCapabilities(xml) {
  const addresses = {};
  for (const service of ['Device', 'Media', 'Events']) {
    const block = findElements(xml, service).find((element) => /XAddr/i.test(element.inner));
    const address = block ? textOf(block.inner, 'XAddr') : null;
    if (address) {
      addresses[service.toLowerCase()] = address;
    }
  }
  return addresses;
}

export function parseDeviceInformation(xml) {
  return {
    manufacturer: textOf(xml, 'Manufacturer') ?? '',
    model: textOf(xml, 'Model') ?? '',
    firmware: textOf(xml, 'FirmwareVersion') ?? '',
    serial: textOf(xml, 'SerialNumber') ?? '',
  };
}

/** Tokens of the video inputs, in the device order (channel 1 first). */
export function parseVideoSources(xml) {
  return findElements(xml, 'VideoSources')
    .map(({ attributes }) => attributeOf(attributes, 'token'))
    .filter(Boolean);
}

export function parseSubscriptionAddress(xml) {
  const reference = findElements(xml, 'SubscriptionReference')[0]?.inner ?? '';
  return textOf(reference, 'Address');
}

// Data items carrying the motion boolean, across firmwares.
const MOTION_DATA_KEYS = ['IsMotion', 'State', 'Motion', 'LogicalState'];
// Source items naming the video input the event is about.
const SOURCE_KEYS = [
  'VideoSourceToken',
  'VideoSourceConfigurationToken',
  'Source',
  'VideoSource',
  'InputToken',
];

/**
 * Motion events of a PullMessages answer: `[{ source, motion }]`, `source`
 * being the token of the video input (or null when the device sends none).
 */
export function parseMotionEvents(xml) {
  const events = [];
  for (const { inner } of findElements(xml, 'NotificationMessage')) {
    const topic = textOf(inner, 'Topic') ?? '';
    if (!/motion/i.test(topic)) {
      continue;
    }
    const sourceBlock = findElements(inner, 'Source')[0]?.inner ?? '';
    const dataBlock = findElements(inner, 'Data')[0]?.inner ?? '';
    const data = simpleItems(dataBlock);
    const key = MOTION_DATA_KEYS.find((name) => data[name] !== undefined && data[name] !== null);
    if (!key) {
      continue;
    }
    const source = simpleItems(sourceBlock);
    const sourceKey = SOURCE_KEYS.find((name) => source[name]);
    events.push({
      source: sourceKey ? source[sourceKey] : null,
      motion: /^(true|1|active)$/i.test(String(data[key]).trim()),
    });
  }
  return events;
}

// --- Client ------------------------------------------------------------------

export class OnvifError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'OnvifError';
    this.status = status;
  }
}

export class OnvifClient {
  /**
   * @param {{ host: string, port: number, username: string, password: string,
   *   fetchImpl?: Function }} options
   */
  constructor({ host, port, username, password, fetchImpl }) {
    this.host = host;
    this.port = port;
    this.username = username;
    this.password = password;
    this.fetchImpl = fetchImpl;
    // Device clock minus ours: the UsernameToken must carry the DEVICE time,
    // or a recorder whose clock drifts refuses every request.
    this.clockOffsetMs = 0;
    this.services = { device: this.url('/onvif/device_service') };
  }

  url(path) {
    return `http://${this.host}:${this.port}${path}`;
  }

  /**
   * Keep the path of an address the device advertises, on the host and port
   * the user configured: devices often advertise an internal or stale IP.
   */
  rebase(address) {
    try {
      const { pathname, search } = new URL(address);
      return this.url(`${pathname}${search}`);
    } catch {
      return address;
    }
  }

  securityHeader() {
    if (!this.username) {
      return '';
    }
    const nonce = randomBytes(16);
    const created = new Date(Date.now() + this.clockOffsetMs).toISOString().replace(/\.\d+Z$/, 'Z');
    const digest = createHash('sha1')
      .update(Buffer.concat([nonce, Buffer.from(created), Buffer.from(this.password)]))
      .digest('base64');
    return (
      '<Security s:mustUnderstand="1" xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">' +
      `<UsernameToken><Username>${escapeXml(this.username)}</Username>` +
      `<Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">${digest}</Password>` +
      `<Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">${nonce.toString('base64')}</Nonce>` +
      `<Created xmlns="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">${created}</Created>` +
      '</UsernameToken></Security>'
    );
  }

  /** Send one SOAP request, resolve the answer XML, throw on a fault. */
  async call(
    url,
    body,
    { action, authenticated = true, timeoutMs = REQUEST_TIMEOUT_MS, signal } = {},
  ) {
    const addressing = action
      ? `<a:Action s:mustUnderstand="1">${action}</a:Action><a:To s:mustUnderstand="1">${escapeXml(url)}</a:To>`
      : '';
    const envelope =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:a="http://www.w3.org/2005/08/addressing">' +
      `<s:Header>${addressing}${authenticated ? this.securityHeader() : ''}</s:Header>` +
      `<s:Body>${body}</s:Body></s:Envelope>`;
    const response = await httpRequest(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/soap+xml; charset=utf-8' },
      body: envelope,
      username: this.username,
      password: this.password,
      timeoutMs,
      signal,
      fetchImpl: this.fetchImpl,
    });
    const xml = response.body.toString('utf8');
    if (response.status === 401) {
      throw new OnvifError('ONVIF refused the username or password', 401);
    }
    if (response.status !== 200 || /<(?:[\w-]+:)?Fault\b/.test(xml)) {
      const reason = textOf(xml, 'Text') ?? textOf(xml, 'faultstring');
      if (/not ?authori[sz]ed|sender ?not ?authori[sz]ed/i.test(`${reason} ${xml}`)) {
        throw new OnvifError('ONVIF refused the username or password', 401);
      }
      throw new OnvifError(`ONVIF error (HTTP ${response.status})${reason ? `: ${reason}` : ''}`);
    }
    return xml;
  }

  /** Align the UsernameToken clock on the device's (unauthenticated call). */
  async syncClock() {
    const xml = await this.call(
      this.services.device,
      `<GetSystemDateAndTime xmlns="${NS.device}"/>`,
      { authenticated: false },
    );
    const deviceTime = parseSystemDateTime(xml);
    if (deviceTime !== null) {
      this.clockOffsetMs = deviceTime - Date.now();
    }
    return this.clockOffsetMs;
  }

  async getCapabilities() {
    const xml = await this.call(
      this.services.device,
      `<GetCapabilities xmlns="${NS.device}"><Category>All</Category></GetCapabilities>`,
    );
    const addresses = parseCapabilities(xml);
    for (const [service, address] of Object.entries(addresses)) {
      this.services[service] = this.rebase(address);
    }
    return this.services;
  }

  async getDeviceInformation() {
    const xml = await this.call(
      this.services.device,
      `<GetDeviceInformation xmlns="${NS.device}"/>`,
    );
    return parseDeviceInformation(xml);
  }

  async getVideoSources() {
    const url = this.services.media ?? this.url('/onvif/media_service');
    return parseVideoSources(await this.call(url, `<GetVideoSources xmlns="${NS.media}"/>`));
  }

  /** Open a PullPoint subscription, resolve its address. */
  async createPullPoint(terminationSeconds) {
    const url = this.services.events ?? this.url('/onvif/event_service');
    const xml = await this.call(
      url,
      `<CreatePullPointSubscription xmlns="${NS.events}"><InitialTerminationTime>PT${terminationSeconds}S</InitialTerminationTime></CreatePullPointSubscription>`,
      { action: ACTIONS.createPullPoint },
    );
    const address = parseSubscriptionAddress(xml);
    if (!address) {
      throw new OnvifError('ONVIF subscription without address');
    }
    return this.rebase(address);
  }

  async pullMessages(address, { timeoutSeconds, limit = 32, signal }) {
    return this.call(
      address,
      `<PullMessages xmlns="${NS.events}"><Timeout>PT${timeoutSeconds}S</Timeout><MessageLimit>${limit}</MessageLimit></PullMessages>`,
      // The device holds the request up to `timeoutSeconds`.
      { action: ACTIONS.pullMessages, timeoutMs: (timeoutSeconds + 10) * 1000, signal },
    );
  }

  async renew(address, terminationSeconds) {
    await this.call(
      address,
      `<Renew xmlns="${NS.wsnt}"><TerminationTime>PT${terminationSeconds}S</TerminationTime></Renew>`,
      { action: ACTIONS.renew },
    );
  }

  async unsubscribe(address) {
    await this.call(address, `<Unsubscribe xmlns="${NS.wsnt}"/>`, {
      action: ACTIONS.unsubscribe,
    });
  }
}
