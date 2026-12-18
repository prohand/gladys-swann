// -----------------------------------------------------------------------------
// Minimal HTTP client for the recorder: plain requests, retried once with the
// authentication the device asks for (HTTP Digest, the usual one on Swann
// recorders and cameras, or Basic).
//
// No dependency: Node's fetch and crypto are enough, and the image must stay
// small. `fetchImpl` is injectable so the tests never touch the network.
// -----------------------------------------------------------------------------

import { createHash, randomBytes } from 'node:crypto';

const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * Parse a `WWW-Authenticate` header: `{ scheme, params }`, params lowercased.
 * Several challenges may be listed; Digest is preferred over Basic.
 */
export function parseAuthenticate(header) {
  if (!header) {
    return null;
  }
  const digestAt = header.search(/digest\s/i);
  if (digestAt >= 0) {
    const params = {};
    const regex = /([a-z0-9_-]+)=(?:"([^"]*)"|([^\s,]*))/gi;
    let match;
    const text = header.slice(digestAt + 'digest '.length);
    while ((match = regex.exec(text)) !== null) {
      params[match[1].toLowerCase()] = match[2] ?? match[3];
    }
    return { scheme: 'digest', params };
  }
  if (/basic/i.test(header)) {
    return { scheme: 'basic', params: {} };
  }
  return null;
}

function hash(algorithm, text) {
  const name = /sha-?256/i.test(algorithm ?? '') ? 'sha256' : 'md5';
  return createHash(name).update(text).digest('hex');
}

/**
 * Build the `Authorization` header answering a Digest challenge (RFC 7616,
 * `qop=auth` or the legacy RFC 2069 form when the device offers no qop).
 */
export function buildDigestAuthorization({ params, method, uri, username, password, cnonce }) {
  const algorithm = params.algorithm ?? 'MD5';
  const ha1 = hash(algorithm, `${username}:${params.realm}:${password}`);
  const ha2 = hash(algorithm, `${method}:${uri}`);
  const qop = (params.qop ?? '')
    .split(',')
    .map((value) => value.trim())
    .includes('auth')
    ? 'auth'
    : null;
  const nc = '00000001';
  const response = qop
    ? hash(algorithm, `${ha1}:${params.nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : hash(algorithm, `${ha1}:${params.nonce}:${ha2}`);
  const parts = [
    `username="${username}"`,
    `realm="${params.realm}"`,
    `nonce="${params.nonce}"`,
    `uri="${uri}"`,
    `algorithm=${algorithm}`,
    `response="${response}"`,
  ];
  if (qop) {
    parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  }
  if (params.opaque !== undefined) {
    parts.push(`opaque="${params.opaque}"`);
  }
  return `Digest ${parts.join(', ')}`;
}

/**
 * Send one request, answering an authentication challenge when the device
 * sends one. Resolves `{ status, headers, body }` (`body` is a Buffer).
 */
export async function httpRequest(url, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body,
    username = '',
    password = '',
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fetchImpl = globalThis.fetch,
    signal,
  } = options;

  const send = async (extraHeaders = {}) => {
    const response = await fetchImpl(url, {
      method,
      headers: { ...headers, ...extraHeaders },
      body,
      // The caller's signal (shutdown) and the timeout both abort it.
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
    });
    return {
      status: response.status,
      headers: response.headers,
      body: Buffer.from(await response.arrayBuffer()),
    };
  };

  const first = await send();
  if (first.status !== 401 || (!username && !password)) {
    return first;
  }
  const challenge = parseAuthenticate(first.headers.get('www-authenticate'));
  if (!challenge) {
    return first;
  }
  if (challenge.scheme === 'basic') {
    const token = Buffer.from(`${username}:${password}`).toString('base64');
    return send({ Authorization: `Basic ${token}` });
  }
  const { pathname, search } = new URL(url);
  return send({
    Authorization: buildDigestAuthorization({
      params: challenge.params,
      method,
      uri: `${pathname}${search}`,
      username,
      password,
      cnonce: randomBytes(8).toString('hex'),
    }),
  });
}
