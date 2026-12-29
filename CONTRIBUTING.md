# Contributing to @ipwho/express

Notes for maintainers. To use the package, see the [README](README.md).

## Development

```bash
npm install
npm test                 # a real Express app against a stand-in API
npm run test:types       # the TypeScript typings
npm run test:package     # packs the tarball; installs it with Express 4 and 5 (needs network for npm)
IPWHO_API_KEY=... npm run test:live   # live API checks (uses 2 lookups; never commit or paste the key)
```

CI (`.github/workflows/ci.yml`) runs the first three on every pull request, on Node.js 18, 20, 22 and 24 with Express 4 and 5. It has no API key and makes no calls to api.ipwho.org.

`test/reply-91.0.0.1.json` is a reply captured from the live API.

## Publishing to npm

From a fresh clone of `main`: `npm ci && npm test && npm publish --access public`. `prepublishOnly` runs the tests again. Before the first release, delete the "Until the first npm release" line from the README.

## Layout

`index.js` (the middleware; no build step) · `index.mjs` (ES module entry) · `index.d.ts` (types) · `test/` · `example/server.js` · `scripts/check-package.sh`.
