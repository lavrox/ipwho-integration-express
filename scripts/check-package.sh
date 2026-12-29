#!/usr/bin/env bash
# Packs the package and installs it into scratch projects, with Express 4 and 5,
# the way a user would: require(), import, and a request through the middleware.
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

tarball=$(cd "$root" && npm pack --silent --pack-destination "$work")

for major in 4 5; do
  dir="$work/express$major"
  mkdir -p "$dir"
  cd "$dir"
  echo '{"name":"consumer","private":true}' > package.json
  npm install --silent --no-audit --no-fund "express@$major" "$work/$tarball"

  cat > smoke.cjs <<'JS'
const assert = require('node:assert/strict');
const express = require('express');
const { ipwho, blockCountries } = require('@ipwho/express');
const app = express();
app.set('trust proxy', 1);
const reply = { success: true, data: { geoLocation: { countryCode: 'DE' } } };
app.use(ipwho({ apiKey: 'k', fetch: async () => new Response(JSON.stringify(reply)) }));
app.use('/blocked', blockCountries(['DE']));
app.get('/', (req, res) => res.json(req.ipwho));
const server = app.listen(0, '127.0.0.1', async () => {
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { 'X-Forwarded-For': '91.0.0.1' };
  assert.equal((await (await fetch(base, { headers })).json()).countryCode, 'DE');
  assert.equal((await fetch(`${base}/blocked`, { headers })).status, 403);
  server.close();
});
JS
  node smoke.cjs
  node --input-type=module -e "import { ipwho, blockCountries, allowCountries } from '@ipwho/express';
    if (![ipwho, blockCountries, allowCountries].every((f) => typeof f === 'function')) process.exit(1);"
  echo "Express $major: ok"
done
