# @ipwho/express

IP geolocation middleware for [Express](https://expressjs.com), using the [IPWho.org](https://www.ipwho.org) IP geolocation API. Add one line and each request carries the visitor's country, currency, time zone and VPN and Tor flags. Block or allow countries with one more.

No dependencies. Express 4.18 or 5, Node.js 18 or later. JavaScript (`require` or `import`), with TypeScript types.

## Install

```bash
npm install @ipwho/express
```

Until the first npm release, install from GitHub: `npm install github:lavrox/ipwho-integration-express`.

## Set up

Get an API key from the [free plan](https://www.ipwho.org/free-plan) (2,000 lookups a day, no card), and keep it on your server:

```bash
export IPWHO_API_KEY=your-key
```

## Use

```js
const express = require('express');
const { ipwho, blockCountries, allowCountries } = require('@ipwho/express');

const app = express();
// app.set('trust proxy', 1); // ONLY behind your own proxy: see "Behind a proxy"

app.use(express.static('public')); // served before the middleware: no lookups, and no country rules
app.use(ipwho());                  // sets req.ipwho

app.get('/', (req, res) => {
  const { countryCode, currency, timezone, isVpn } = req.ipwho;
  res.json({ countryCode, currency, timezone, isVpn });
});

app.use('/shop', blockCountries(['AQ']));
app.use('/members', allowCountries(['AU', 'NZ']));
```

With ES modules: `import { ipwho, blockCountries, allowCountries } from '@ipwho/express';`

With TypeScript, install `@types/express` too. `req.ipwho` is typed as optional, so write `req.ipwho?.countryCode`.

## What `req.ipwho` holds

For the address `91.0.0.1`:

| Field | Example | |
| --- | --- | --- |
| `ip` | `"91.0.0.1"` | The public address that was looked up. |
| `countryCode` | `"DE"` | Two-letter country code. |
| `country` | `"Germany"` | |
| `isEU` | `true` | Is the country in the EU. |
| `currency` | `"EUR"` | The currency of the country. |
| `timezone` | `"Europe/Berlin"` | IANA time zone name. |
| `isVpn` | `false` | VPN flag. |
| `isTor` | `false` | Tor flag. |
| `data` | `{ geoLocation, timezone, currency, security }` | The API's reply, with its own key names (for example `postal_Code`). |
| `error` | `null` | Why there is no answer, if there is none. |

Any field can be `null`. `region` and `city` often are. Location from an IP address is an estimate, and a visitor using a VPN can appear to be in another country. The VPN and Tor flags are basic signals, not a fraud check.

## Block or allow countries

```js
app.use(blockCountries(['AQ']));                           // 403 for these
app.use(blockCountries(['AQ'], { status: 451 }));          // your own status
app.use(allowCountries(['AU'], { unknown: 'block' }));     // only these
app.use(blockCountries(['AQ'], {
  onBlock: (req, res) => res.redirect('/not-available'),   // your own response
}));
```

Put `ipwho()` before them. A refusal is marked `Cache-Control: private, no-store`. If a CDN or page cache answers without running your app, your rules don't run, so don't let it cache the pages you guard.

## When there is no answer

**By default, a visitor whose country is unknown is let through**, by both `blockCountries` and `allowCountries`. This includes the case where your daily lookups have run out. Pass `unknown: 'block'` to refuse unknown visitors instead. That also refuses visitors on your own machine or private network, and every new visitor while lookups can't be made.

A country that is already known stays known: if a later lookup for that address fails or is refused, the last answer is used.

A failed lookup never fails the request (an error thrown by your own `getIp` or `skip` goes to Express's error handler). `req.ipwho.error` says what happened:

| `error` | Meaning |
| --- | --- |
| `no_public_ip` | The address is private, local or missing. Nothing was sent. |
| `not_found` | The API does not recognise the address. |
| `skipped` | Your `skip` function returned true. |
| `timeout`, `network_error`, `bad_response`, `http_500`, `runtime_unavailable` and similar | The lookup failed. It is tried again after a minute. |
| `invalid_api_key`, `missing_entitlement`, `rate_limit_exceeded`, `burst_limit_exceeded` and other [API refusals](https://www.ipwho.org/docs/gettingstarted/errors) (401, 403, 429) | The API refused. The middleware stops calling for a minute (a second for the burst limit), then tries again. |

Failures are printed with `console.warn`. Pass `onError` to send them elsewhere. Your key is never in them.

## Behind a proxy

The middleware looks up `req.ip`, which follows Express's [`trust proxy`](https://expressjs.com/en/guide/behind-proxies.html) setting. Behind a proxy or load balancer, set it to the number of proxies you control. Too low, and every visitor looks like your proxy: they all get no country, or the proxy's country, and no error says so. Too high, or `true`, and a visitor can choose their own address and get past your rules. With no proxy, leave it unset. On a host that puts the address in its own header, pass `getIp`:

```js
app.use(ipwho({ getIp: (req) => req.get('cf-connecting-ip') })); // only if Cloudflare is in front
```

The guide to [a visitor's real IP address](https://www.ipwho.org/guides/get-visitor-ip-address) covers common hosts.

## Lookups and caching

Each new visitor address uses one lookup (IPv6 addresses in the same /64 share one). The answer is kept in memory for 24 hours, and requests that arrive together share one lookup. A restart empties the cache, and each process keeps its own. Bots have IP addresses too, so count their traffic when you choose a plan.

## Options

| Option | Default | |
| --- | --- | --- |
| `apiKey` | `process.env.IPWHO_API_KEY` | Sent in the `X-API-Key` header, never in the URL. |
| `timeoutMs` | `1500` | Longest a request waits for a lookup. |
| `cacheTtlMs` | 24 hours | How long an answer is kept. |
| `maxEntries` | `10000` | Most addresses kept in memory. |
| `getIp(req)` | `req.ip` | Where the visitor's address comes from. |
| `skip(req)` | none | Return true to make no lookup. Country rules then treat the country as unknown. |
| `onError(error)` | `console.warn` | Has `error.code` and `error.status`. |
| `fetch` | global `fetch` | For tests or an outbound proxy. |

## Privacy

The middleware sends visitors' IP addresses to IPWho.org. IP addresses can be personal data, so say so in your privacy notice.

## Links

- [IPWho.org](https://www.ipwho.org)
- [Free API key](https://www.ipwho.org/free-plan)
- [API documentation](https://www.ipwho.org/docs)
- [Block or redirect visitors by country in Node.js](https://www.ipwho.org/guides/block-countries-nodejs)
- [Source](https://github.com/lavrox/ipwho-integration-express)

Built and run by [Lavrox](https://lavrox.com). MIT licence.
