import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDigestAuthorization, httpRequest, parseAuthenticate } from '../src/swann/http.js';

test('parseAuthenticate reads a Digest challenge and prefers it over Basic', () => {
  const challenge = parseAuthenticate(
    'Basic realm="x", Digest realm="IP Camera", qop="auth", nonce="abc,def", opaque=xyz',
  );
  assert.equal(challenge.scheme, 'digest');
  assert.equal(challenge.params.realm, 'IP Camera');
  assert.equal(challenge.params.nonce, 'abc,def');
  assert.equal(challenge.params.opaque, 'xyz');
  assert.deepEqual(parseAuthenticate('Basic realm="x"'), { scheme: 'basic', params: {} });
  assert.equal(parseAuthenticate(null), null);
});

test('buildDigestAuthorization matches the RFC 2617 example', () => {
  const header = buildDigestAuthorization({
    params: {
      realm: 'testrealm@host.com',
      qop: 'auth,auth-int',
      nonce: 'dcd98b7102dd2f0e8b11d0f600bfb0c093',
      opaque: '5ccc069c403ebaf9f0171e9517f40e41',
    },
    method: 'GET',
    uri: '/dir/index.html',
    username: 'Mufasa',
    password: 'Circle Of Life',
    cnonce: '0a4f113b',
  });
  assert.match(header, /^Digest /);
  assert.match(header, /response="6629fae49393a05397450978507c4ef1"/);
  assert.match(header, /qop=auth, nc=00000001, cnonce="0a4f113b"/);
  assert.match(header, /opaque="5ccc069c403ebaf9f0171e9517f40e41"/);
});

test('httpRequest answers a Digest challenge with a second request', async () => {
  const seen = [];
  const fetchImpl = async (url, init) => {
    seen.push(init.headers.Authorization);
    if (!init.headers.Authorization) {
      return new Response('', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Digest realm="r", nonce="n", qop="auth"' },
      });
    }
    return new Response('ok', { status: 200 });
  };
  const response = await httpRequest('http://cam/snap.jpg?ch=1', {
    username: 'admin',
    password: 'secret',
    fetchImpl,
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.toString(), 'ok');
  assert.equal(seen.length, 2);
  assert.match(seen[1], /uri="\/snap.jpg\?ch=1"/);
  assert.doesNotMatch(seen[1], /secret/, 'the password never travels in clear with Digest');
});

test('httpRequest answers a Basic challenge, and does not retry without credentials', async () => {
  const fetchImpl = async (url, init) =>
    init.headers.Authorization === `Basic ${Buffer.from('admin:pw').toString('base64')}`
      ? new Response('ok', { status: 200 })
      : new Response('', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="r"' } });
  const ok = await httpRequest('http://cam/', { username: 'admin', password: 'pw', fetchImpl });
  assert.equal(ok.status, 200);
  const refused = await httpRequest('http://cam/', { fetchImpl });
  assert.equal(refused.status, 401);
});
