'use strict';

// Checks against the real API. Uses 2 lookups. Run by hand, not in CI:
//   IPWHO_API_KEY=... npm run test:live
const assert = require('node:assert/strict');
const express = require('express');
const { ipwho, blockCountries } = require('@ipwho/express');

async function main() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(ipwho({ timeoutMs: 10_000 }));
  app.get('/blocked', blockCountries(['DE']), (req, res) => res.send('in'));
  app.get('/', (req, res) => res.json(req.ipwho));
  const server = app.listen(0, '127.0.0.1');
  await new Promise((done) => server.once('listening', done));
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (ip, path = '/') => fetch(base + path, { headers: { 'X-Forwarded-For': ip } });

  try {
    const germany = await (await get('91.0.0.1')).json();
    console.log(JSON.stringify(germany, null, 2));
    assert.equal(germany.error, null);
    assert.equal(germany.countryCode, 'DE');
    assert.equal(germany.currency, 'EUR');
    assert.equal(germany.timezone, 'Europe/Berlin');
    assert.equal(typeof germany.isVpn, 'boolean');
    assert.equal(typeof germany.isTor, 'boolean');
    assert.equal((await get('91.0.0.1', '/blocked')).status, 403);

    const v6 = await (await get('2a02:8100::1')).json();
    assert.equal(v6.error, null, 'IPv6 lookup');
    assert.match(v6.countryCode, /^[A-Z]{2}$/);
    console.log('IPv6:', v6.countryCode, v6.timezone, v6.currency);

    const bad = express();
    bad.set('trust proxy', 1);
    bad.use(ipwho({ apiKey: 'not-a-real-key', timeoutMs: 10_000, onError: () => {} }));
    bad.get('/', (req, res) => res.json(req.ipwho));
    const badServer = bad.listen(0, '127.0.0.1');
    await new Promise((done) => badServer.once('listening', done));
    const refused = await (
      await fetch(`http://127.0.0.1:${badServer.address().port}/`, { headers: { 'X-Forwarded-For': '91.0.0.1' } })
    ).json();
    badServer.close();
    assert.equal(refused.error, 'invalid_api_key');
    console.log('live checks passed');
  } finally {
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
