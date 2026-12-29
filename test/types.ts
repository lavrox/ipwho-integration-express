// Compiled by "npm run test:types", never run: the typings match how the package is used.
import express from 'express';
import { ipwho, blockCountries, allowCountries, type IpwhoInfo } from '@ipwho/express';

const app = express();
app.use(ipwho());
app.use(ipwho({ apiKey: 'k', timeoutMs: 500, skip: (req) => req.path === '/health', getIp: (req) => req.ip }));
app.use(ipwho({ onError: (error) => console.log(error.code, error.status) }));
app.use('/a', blockCountries(['KP'], { status: 451, unknown: 'block' }));
app.use('/b', allowCountries(['AU', 'NZ'], { onBlock: (req, res) => void res.redirect('/sorry') }));

app.get('/', (req, res) => {
  const info: IpwhoInfo | undefined = req.ipwho;
  const code: string | null | undefined = info?.countryCode;
  const postal: string | null | undefined = info?.data?.geoLocation?.postal_Code;
  res.json({ code, postal });
});

app.use(ipwho({ getIp: async (req) => req.ip, skip: async () => false }));

app.get('/readonly', (req) => {
  const data = req.ipwho?.data;
  // @ts-expect-error the reply is frozen
  if (data?.geoLocation) data.geoLocation.city = 'x';
});

// @ts-expect-error "unknown" takes only "allow" or "block"
blockCountries(['KP'], { unknown: 'deny' });
// @ts-expect-error a list, not a string
blockCountries('KP');
