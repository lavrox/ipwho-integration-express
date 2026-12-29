'use strict';

// A real Express app, with a stand-in for the API. No key, no network.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { ipwho, blockCountries, allowCountries } = require('@ipwho/express');

// A reply captured from GET /ip/91.0.0.1?get=geoLocation,timezone,currency,security
const GERMANY = require('./reply-91.0.0.1.json');

const json = (status, body) => new Response(JSON.stringify(body), { status });

function fakeApi(reply = () => json(200, GERMANY)) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    return reply(url, init, calls.length);
  };
  return { calls, fetch };
}

async function serve(t, setup) {
  const app = express();
  app.set('trust proxy', 1);
  setup(app);
  app.use((req, res) => res.json(req.ipwho ?? null));
  app.use((err, req, res, next) => res.status(500).send(err.message)); // eslint-disable-line no-unused-vars
  const server = app.listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return (ip, path = '/') => fetch(base + path, { headers: ip ? { 'X-Forwarded-For': ip } : {} });
}

const quiet = () => {};
const options = (api, extra) => ({ apiKey: 'test-key', fetch: api.fetch, onError: quiet, ...extra });

test('sets country, currency, time zone and VPN/Tor flags', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  const body = await (await get('91.0.0.1')).json();
  assert.equal(body.ip, '91.0.0.1');
  assert.equal(body.countryCode, 'DE');
  assert.equal(body.country, 'Germany');
  assert.equal(body.isEU, true);
  assert.equal(body.currency, 'EUR');
  assert.equal(body.timezone, 'Europe/Berlin');
  assert.equal(body.isVpn, false);
  assert.equal(body.isTor, false);
  assert.equal(body.error, null);
  assert.equal(body.data.geoLocation.postal_Code, '40211'); // the API's own key names
  assert.equal('current_time' in body.data.timezone, false);
});

test('an address with no known country gives nulls, not "in the EU"', async (t) => {
  // The shape returned for 2606:4700:4700::1111 on 29 December 2026.
  const api = fakeApi(() =>
    json(200, { success: true, data: { currency: null, geoLocation: { countryCode: null, country: null, is_in_eu: true } } }),
  );
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  const body = await (await get('2606:4700:4700::1111')).json();
  assert.equal(body.countryCode, null);
  assert.equal(body.isEU, null);
  assert.equal(body.currency, null);
  assert.equal(body.timezone, null);
  assert.equal(body.isVpn, null);
  assert.equal(body.error, null);
});

test('sends the key in a header only, and refuses redirects', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  await get('91.0.0.1');
  const [{ url, init }] = api.calls;
  assert.equal(url, 'https://api.ipwho.org/ip/91.0.0.1?get=geoLocation,timezone,currency,security');
  assert.equal(init.headers['X-API-Key'], 'test-key');
  assert.equal(init.redirect, 'manual');
  assert.ok(init.signal instanceof AbortSignal);
});

test('one lookup for repeat and simultaneous requests from one address', async (t) => {
  const api = fakeApi(async () => {
    await new Promise((done) => setTimeout(done, 30));
    return json(200, GERMANY);
  });
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  await Promise.all([get('91.0.0.1'), get('91.0.0.1'), get('91.0.0.1')]);
  await get('91.0.0.1');
  assert.equal(api.calls.length, 1);
});

test('looks an address up again when the cache time is over', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api, { cacheTtlMs: 1 }))));
  await get('91.0.0.1');
  await new Promise((done) => setTimeout(done, 10));
  await get('91.0.0.1');
  assert.equal(api.calls.length, 2);
});

test('keeps at most maxEntries addresses', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api, { maxEntries: 1 }))));
  await get('91.0.0.1');
  await get('91.0.0.2');
  await get('91.0.0.1');
  assert.equal(api.calls.length, 3);
});

test('private and local addresses are not sent to the API', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  for (const ip of [undefined, '10.0.0.1', '192.168.1.5', '::1', 'fd00::1', '::ffff:127.0.0.1', 'garbage']) {
    const body = await (await get(ip)).json();
    assert.equal(body.error, 'no_public_ip', String(ip));
  }
  assert.equal(api.calls.length, 0);
});

test('cleans ports and IPv4-mapped forms, and handles IPv6', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  assert.equal((await (await get('91.0.0.1:5555')).json()).ip, '91.0.0.1');
  assert.equal((await (await get('::ffff:91.0.0.2')).json()).ip, '91.0.0.2');
  assert.equal((await (await get('[2a02:8100::1]:443')).json()).ip, '2a02:8100::1');
});

test('IPv4 written as IPv6, in any spelling, is looked up as that IPv4 address', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  const cases = [
    ['::ffff:5b00:1', '91.0.0.1'],
    ['::FFFF:5B00:0002', '91.0.0.2'],
    ['0:0:0:0:0:ffff:5b00:3', '91.0.0.3'],
    ['0000:0000:0000:0000:0000:ffff:91.0.0.4', '91.0.0.4'],
    ['[::ffff:91.0.0.5]:443', '91.0.0.5'],
  ];
  for (const [sent, ip] of cases) assert.equal((await (await get(sent)).json()).ip, ip, sent);
  assert.equal(api.calls.length, cases.length); // one each: they are different visitors
  assert.equal((await (await get('::ffff:a00:1')).json()).error, 'no_public_ip'); // 10.0.0.1
});

test('a visitor cannot pick their address past the trusted proxy', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  const body = await (await get('8.8.4.4, 91.0.0.1')).json();
  assert.equal(body.ip, '91.0.0.1');
});

test('skip makes no lookup', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api, { skip: (req) => req.path === '/health' }))));
  assert.equal((await (await get('91.0.0.1', '/health')).json()).error, 'skipped');
  assert.equal(api.calls.length, 0);
});

test('failures never fail the request, and say why', async (t) => {
  const cases = [
    ['not_found', () => json(404, { success: false, message: 'Reserved range/Invalid IP address' })],
    ['invalid_api_key', () => json(401, { error: 'invalid_api_key' })],
    ['missing_entitlement', () => json(403, { error: 'missing_entitlement' })],
    ['rate_limit_exceeded', () => json(429, { error: 'rate_limit_exceeded' })],
    ['http_500', () => json(500, { success: false, message: 'lookup error' })],
    ['http_302', () => new Response(null, { status: 302, headers: { location: 'https://example.com' } })],
    ['bad_response', () => new Response('<html>', { status: 200 })],
    ['network_error', () => Promise.reject(new TypeError('fetch failed'))],
  ];
  for (const [code, reply] of cases) {
    const api = fakeApi(reply);
    const get = await serve(t, (app) => app.use(ipwho(options(api))));
    const res = await get('91.0.0.1');
    assert.equal(res.status, 200, code);
    const body = await res.json();
    assert.equal(body.error, code);
    assert.equal(body.countryCode, null, code);
    assert.equal(body.data, null, code);
  }
});

test('a slow API is given up on after timeoutMs', async (t) => {
  const api = fakeApi(
    (url, init) =>
      new Promise((done, reject) => {
        const timer = setTimeout(() => done(json(200, GERMANY)), 2000);
        init.signal.addEventListener('abort', () => {
          clearTimeout(timer);
          reject(init.signal.reason);
        });
      }),
  );
  const get = await serve(t, (app) => app.use(ipwho(options(api, { timeoutMs: 20 }))));
  assert.equal((await (await get('91.0.0.1')).json()).error, 'timeout');
});

test('after a refusal it stops calling for a while', async (t) => {
  for (const status of [401, 403, 429]) {
    const api = fakeApi(() => json(status, { error: 'rate_limit_exceeded' }));
    const get = await serve(t, (app) => app.use(ipwho(options(api))));
    await get('91.0.0.1');
    const body = await (await get('91.0.0.2')).json();
    assert.equal(body.error, 'rate_limit_exceeded');
    assert.equal(api.calls.length, 1, String(status));
  }
});

test('after a burst limit it calls again about a second later', async (t) => {
  const api = fakeApi((url, init, n) => (n === 1 ? json(429, { error: 'burst_limit_exceeded' }) : json(200, GERMANY)));
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  await get('91.0.0.1');
  await new Promise((done) => setTimeout(done, 1100));
  assert.equal((await (await get('91.0.0.1')).json()).countryCode, 'DE');
});

test('errors reported to onError never contain the key', async (t) => {
  const seen = [];
  const api = fakeApi(() => Promise.reject(new TypeError('bad header: secret-key-123')));
  const get = await serve(t, (app) =>
    app.use(ipwho({ apiKey: 'secret-key-123', fetch: api.fetch, onError: (e) => seen.push(e) })),
  );
  await get('91.0.0.1');
  assert.equal(seen.length, 1);
  assert.doesNotMatch(`${seen[0].message} ${seen[0].stack} ${JSON.stringify(seen[0])}`, /secret-key-123/);
});

test('a throwing onError does not fail the request', async (t) => {
  const api = fakeApi(() => json(500, {}));
  const get = await serve(t, (app) =>
    app.use(
      ipwho(options(api, { onError: () => { throw new Error('logger down'); } })),
    ),
  );
  assert.equal((await get('91.0.0.1')).status, 200);
});

test('an async onError that rejects does not crash the process', async (t) => {
  const api = fakeApi(() => json(500, {}));
  const get = await serve(t, (app) =>
    app.use(ipwho(options(api, { onError: async () => { throw new Error('logger down'); } }))),
  );
  assert.equal((await get('91.0.0.1')).status, 200);
  await new Promise((done) => setTimeout(done, 20)); // an unhandled rejection would fail the run here
});

test('a late burst refusal does not cut a longer pause short', async (t) => {
  const api = fakeApi(async (url) => {
    const burst = url.includes('91.0.0.2');
    await new Promise((done) => setTimeout(done, burst ? 60 : 5));
    return json(429, { error: burst ? 'burst_limit_exceeded' : 'rate_limit_exceeded' });
  });
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  await Promise.all([get('91.0.0.1'), get('91.0.0.2')]);
  await new Promise((done) => setTimeout(done, 1100));
  assert.equal((await (await get('91.0.0.3')).json()).error, 'rate_limit_exceeded');
  assert.equal(api.calls.length, 2);
});

test('blockCountries refuses a listed country and lets others through', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => {
    app.use(ipwho(options(api)));
    app.use('/blocked', blockCountries(['de']));
    app.use('/legal', blockCountries(['DE'], { status: 451 }));
    app.use('/other', blockCountries(['FR']));
    app.use('/custom', blockCountries(['DE'], { onBlock: (req, res) => res.redirect(302, '/sorry') }));
  });
  const blocked = await get('91.0.0.1', '/blocked');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get('cache-control'), 'private, no-store');
  assert.equal((await get('91.0.0.1', '/legal')).status, 451);
  assert.equal((await get('91.0.0.1', '/other')).status, 200);
  const custom = await fetch(`${blocked.url.replace('/blocked', '/custom')}`, {
    headers: { 'X-Forwarded-For': '91.0.0.1' },
    redirect: 'manual',
  });
  assert.equal(custom.status, 302);
});

test('an onBlock that fails refuses with an error, and does not crash', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => {
    app.use(ipwho(options(api)));
    app.use('/async', blockCountries(['DE'], { onBlock: async () => { throw new Error('view missing'); } }));
    app.use('/sync', blockCountries(['DE'], { onBlock: () => { throw new Error('view missing'); } }));
  });
  for (const path of ['/async', '/sync']) {
    const res = await get('91.0.0.1', path);
    assert.equal(res.status, 500, path);
    assert.equal(await res.text(), 'view missing', path);
  }
});

test('allowCountries lets through only the listed countries', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => {
    app.use(ipwho(options(api)));
    app.use('/eu', allowCountries(['DE', 'FR']));
    app.use('/au', allowCountries(['AU']));
  });
  assert.equal((await get('91.0.0.1', '/eu')).status, 200);
  assert.equal((await get('91.0.0.1', '/au')).status, 403);
});

test('an unknown country is let through, unless unknown is "block"', async (t) => {
  const api = fakeApi(() => json(500, {}));
  const get = await serve(t, (app) => {
    app.use(ipwho(options(api)));
    app.use('/lenient', allowCountries(['AU']), blockCountries(['DE']));
    app.use('/strict', blockCountries(['DE'], { unknown: 'block' }));
  });
  assert.equal((await get('91.0.0.1', '/lenient')).status, 200);
  assert.equal((await get('91.0.0.1', '/strict')).status, 403);
});

test('a country rule without ipwho() is an error, not a silent pass', async (t) => {
  const get = await serve(t, (app) => app.use(blockCountries(['DE'])));
  const res = await get('91.0.0.1');
  assert.equal(res.status, 500);
  assert.match(await res.text(), /add app\.use\(ipwho\(\)\) before it/);
});

test('setup mistakes fail at start', () => {
  const previous = process.env.IPWHO_API_KEY;
  delete process.env.IPWHO_API_KEY;
  try {
    assert.throws(() => ipwho(), /IPWHO_API_KEY/);
    assert.throws(() => ipwho({ apiKey: '  ' }), /IPWHO_API_KEY/);
  } finally {
    if (previous !== undefined) process.env.IPWHO_API_KEY = previous;
  }
  assert.throws(() => blockCountries('DE'), /array/);
  assert.throws(() => blockCountries(['Germany']), /two-letter/);
  assert.throws(() => blockCountries(['UK']), /GB/);
  assert.throws(() => allowCountries([]), /empty/);
  assert.throws(() => blockCountries(['DE'], { unknown: 'deny' }), /unknown/);
  assert.doesNotThrow(() => blockCountries(''.split(',')));
});

test('a 404 that is not from the API is a failure, not an answer', async (t) => {
  const api = fakeApi(() => new Response('<html>not found</html>', { status: 404 }));
  const seen = [];
  const get = await serve(t, (app) => app.use(ipwho(options(api, { onError: (e) => seen.push(e.code) }))));
  assert.equal((await (await get('91.0.0.1')).json()).error, 'http_404');
  assert.deepEqual(seen, ['http_404']);
});

test('a known country is kept when a later lookup fails or is refused', async (t) => {
  for (const status of [500, 429]) {
    const api = fakeApi((url, init, n) => (n === 1 ? json(200, GERMANY) : json(status, { error: 'rate_limit_exceeded' })));
    const get = await serve(t, (app) => app.use(ipwho(options(api, { cacheTtlMs: 1 })), blockCountries(['DE'])));
    for (let i = 0; i < 3; i += 1) {
      assert.equal((await get('91.0.0.1')).status, 403, `${status}, request ${i + 1}`);
      await new Promise((done) => setTimeout(done, 10));
    }
  }
});

test('IPv6 addresses in one /64 share a lookup, each keeping its own ip', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  assert.equal((await (await get('2a02:8100:1:2::1')).json()).ip, '2a02:8100:1:2::1');
  const second = await (await get('2a02:8100:0001:0002:ffff:ffff:ffff:ffff')).json();
  assert.equal(second.ip, '2a02:8100:0001:0002:ffff:ffff:ffff:ffff');
  assert.equal(second.countryCode, 'DE');
  assert.equal(api.calls.length, 1);
  await get('2a02:8100:1:3::1');
  await get('2a02:8100::1');
  assert.equal(api.calls.length, 3);
});

test('reserved and documentation addresses are not sent', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) => app.use(ipwho(options(api))));
  for (const ip of ['192.0.2.1', '198.51.100.7', '203.0.113.9', '2001:db8::1', '64:ff9b::5b00:1']) {
    assert.equal((await (await get(ip)).json()).error, 'no_public_ip', ip);
  }
  assert.equal(api.calls.length, 0);
});

test('warns once when a forwarded request has no public address', async (t) => {
  const api = fakeApi();
  const seen = [];
  const get = await serve(t, (app) => app.use(ipwho(options(api, { onError: (e) => seen.push(e.message) }))));
  await get(undefined);
  assert.equal(seen.length, 0); // local development: nothing forwarded, nothing to say
  await get('10.0.0.1');
  await get('10.0.0.2');
  assert.equal(seen.length, 1);
  assert.match(seen[0], /trust proxy/);
});

test('timeoutMs holds even when fetch ignores the signal', async (t) => {
  const api = fakeApi(() => new Promise(() => {}));
  const get = await serve(t, (app) => app.use(ipwho(options(api, { timeoutMs: 20 }))));
  assert.equal((await (await get('91.0.0.1')).json()).error, 'timeout');
});

test('getIp and skip may be async', async (t) => {
  const api = fakeApi();
  const get = await serve(t, (app) =>
    app.use(ipwho(options(api, { getIp: async () => '91.0.0.9', skip: async (req) => req.path === '/health' }))),
  );
  assert.equal((await (await get()).json()).ip, '91.0.0.9');
  assert.equal((await (await get(undefined, '/health')).json()).error, 'skipped');
});

test('options of the wrong type fail at start', () => {
  for (const bad of [{ timeoutMs: '1500' }, { timeoutMs: NaN }, { timeoutMs: 0 }, { cacheTtlMs: '50' },
    { maxEntries: NaN }, { maxEntries: 0 }, { getIp: 'x-real-ip' }, { skip: true }]) {
    assert.throws(() => ipwho({ apiKey: 'k', ...bad }), TypeError, Object.keys(bad)[0]);
  }
  assert.throws(() => blockCountries(['EU']), /not a country/);
});

test('works when imported as an ES module', async () => {
  const esm = await import('@ipwho/express');
  assert.equal(esm.ipwho, ipwho);
  assert.equal(esm.blockCountries, blockCountries);
  assert.equal(esm.allowCountries, allowCountries);
});
