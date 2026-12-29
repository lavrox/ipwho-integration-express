'use strict';

// Run from the repository root:
//   npm install
//   IPWHO_API_KEY=your-key TRUSTED_PROXIES=1 npm run example
//   curl -H 'X-Forwarded-For: 91.0.0.1' http://localhost:3000/
// TRUSTED_PROXIES=1 lets the header above stand in for a visitor's address while
// you test. In production, set it to the number of proxies you really have.
const express = require('express');
const { ipwho, blockCountries, allowCountries } = require('@ipwho/express');

const app = express();
app.set('trust proxy', Number(process.env.TRUSTED_PROXIES || 0));
app.use(ipwho({ skip: (req) => req.path === '/favicon.ico' }));

app.get('/', (req, res) => {
  const { countryCode, currency, timezone, isVpn, isTor, error } = req.ipwho;
  res.json({ countryCode, currency, timezone, isVpn, isTor, error });
});

// Refused for the listed countries.
app.get('/shop', blockCountries((process.env.BLOCKED_COUNTRIES || 'AQ').split(',')), (req, res) => {
  res.send(`Shop open. Prices in ${req.ipwho.currency || 'USD'}.\n`);
});

// Only for Australia and New Zealand, and refused when the country is unknown.
app.get('/anz', allowCountries(['AU', 'NZ'], { unknown: 'block' }), (req, res) => {
  res.send('Kia ora, and g’day.\n');
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`http://localhost:${port}`));
