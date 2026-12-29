import type { NextFunction, Request, RequestHandler, Response } from 'express';

/** The `data` object of the API reply, with the API's own key names. */
export interface IpwhoData {
  geoLocation?: {
    continent: string | null;
    continentCode: string | null;
    country: string | null;
    countryCode: string | null;
    capital: string | null;
    region: string | null;
    regionCode: string | null;
    city: string | null;
    postal_Code: string | null;
    dial_code: string | null;
    is_in_eu: boolean;
    latitude: number | null;
    longitude: number | null;
    accuracy_radius: number | null;
  };
  /** `current_time` is removed, because the reply is cached. */
  timezone?: {
    time_zone: string | null;
    abbr: string | null;
    offset: number | null;
    is_dst: boolean | null;
    utc: string | null;
  };
  currency?: { code: string; symbol: string; name: string; name_plural: string } | null;
  security?: { isVpn: boolean; isTor: boolean; isThreat: 'low' | 'medium' | 'high' };
}

type DeepReadonly<T> = T extends object ? { readonly [K in keyof T]: DeepReadonly<T[K]> } : T;

export interface IpwhoInfo {
  /** The public address that was looked up, or null. */
  readonly ip: string | null;
  /** Two-letter code, for example "DE". */
  readonly countryCode: string | null;
  readonly country: string | null;
  /** null when the country is not known. */
  readonly isEU: boolean | null;
  /** Currency code, for example "EUR". */
  readonly currency: string | null;
  /** IANA time zone name, for example "Europe/Berlin". */
  readonly timezone: string | null;
  readonly isVpn: boolean | null;
  readonly isTor: boolean | null;
  readonly data: DeepReadonly<IpwhoData> | null;
  /**
   * null when the lookup answered. Otherwise "no_public_ip", "skipped",
   * "not_found", "timeout", "network_error", "bad_response", "http_<status>"
   * or the API's error code, such as "rate_limit_exceeded".
   */
  readonly error: string | null;
}

export interface IpwhoOptions {
  /** Default: process.env.IPWHO_API_KEY */
  apiKey?: string;
  /** Longest a request waits for a lookup. Default 1500. */
  timeoutMs?: number;
  /** How long an answer is kept. Default 24 hours. */
  cacheTtlMs?: number;
  /** Most addresses kept in memory. Default 10000. */
  maxEntries?: number;
  /** Default: req.ip, which follows Express's "trust proxy" setting. */
  getIp?: (req: Request) => string | undefined | Promise<string | undefined>;
  /** Return true to make no lookup for this request. */
  skip?: (req: Request) => boolean | Promise<boolean>;
  /** Called when a lookup fails. Default: console.warn. */
  onError?: (error: Error & { code: string; status?: number }) => void | Promise<void>;
  /** Replaces the global fetch, for tests or an outbound proxy. */
  fetch?: typeof fetch;
}

export interface CountryGateOptions {
  /** What to do when the country is not known. Default "allow". */
  unknown?: 'allow' | 'block';
  /** Status of a refusal. Default 403; 451 means "unavailable for legal reasons". */
  status?: number;
  /** Send your own response instead. It must send one (or call next). */
  onBlock?: (req: Request, res: Response, next: NextFunction) => unknown;
}

export function ipwho(options?: IpwhoOptions): RequestHandler;
export function blockCountries(codes: readonly string[], options?: CountryGateOptions): RequestHandler;
export function allowCountries(codes: readonly string[], options?: CountryGateOptions): RequestHandler;

declare global {
  namespace Express {
    interface Request {
      ipwho?: IpwhoInfo;
    }
  }
}
