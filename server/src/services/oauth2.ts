import crypto from 'node:crypto';
import { platformEnv, parseCommaList } from '../config.js';
import { oauth2IdentitySubject } from './auth.js';
import type { OAuth2Identity, OAuth2PendingState } from '../types.js';

export interface OAuth2Config {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  userinfoEndpoint: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  userRedirectUri: string;
  scopes: string;
  adminEmails: string;
  adminSubjects: string;
}

export interface OAuth2ProviderConfig {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  userinfoEndpoint: string;
}

const HTTP_TIMEOUT_MS = 15_000;
const OAUTH2_STATE_TTL_SECONDS = 600;

export function oauth2Config(): OAuth2Config {
  return {
    issuer: platformEnv('OAUTH2_ISSUER').replace(/\/+$/, ''),
    authorizationEndpoint: platformEnv('OAUTH2_AUTHORIZATION_ENDPOINT'),
    tokenEndpoint: platformEnv('OAUTH2_TOKEN_ENDPOINT'),
    userinfoEndpoint: platformEnv('OAUTH2_USERINFO_ENDPOINT'),
    clientId: platformEnv('OAUTH2_CLIENT_ID'),
    clientSecret: platformEnv('OAUTH2_CLIENT_SECRET'),
    redirectUri: platformEnv('OAUTH2_REDIRECT_URI'),
    userRedirectUri: platformEnv('OAUTH2_USER_REDIRECT_URI'),
    scopes: platformEnv('OAUTH2_SCOPES', 'openid profile email') || 'openid profile email',
    adminEmails: platformEnv('OAUTH2_ADMIN_EMAILS'),
    adminSubjects: platformEnv('OAUTH2_ADMIN_SUBJECTS'),
  };
}

export function oauth2Enabled(requireAdmin = true): boolean {
  const config = oauth2Config();
  const baseEnabled =
    config.clientId !== '' &&
    config.clientSecret !== '' &&
    config.redirectUri !== '' &&
    config.userRedirectUri !== '' &&
    (config.issuer !== '' ||
      (config.authorizationEndpoint !== '' &&
        config.tokenEndpoint !== '' &&
        config.userinfoEndpoint !== ''));
  if (!baseEnabled || !requireAdmin) {
    return baseEnabled;
  }
  return config.adminEmails !== '' || config.adminSubjects !== '';
}

function oauth2RedirectUri(config: OAuth2Config, purpose: 'admin' | 'user'): string {
  if (purpose === 'user' && config.userRedirectUri !== '') {
    return config.userRedirectUri;
  }
  if (purpose !== 'user' && config.redirectUri !== '') {
    return config.redirectUri;
  }
  throw new Error('OAuth2 redirect URI is not configured.');
}

async function oauth2HttpJson(
  url: string,
  method: 'GET' | 'POST' = 'GET',
  body?: Record<string, string>,
  headers: Record<string, string> = {}
): Promise<Record<string, unknown>> {
  const init: RequestInit = {
    method,
    headers: {
      Accept: 'application/json',
      ...headers,
    },
    signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
  };
  if (method === 'POST' && body) {
    init.body = new URLSearchParams(body).toString();
  }

  let response: Response;
  try {
    response = await fetch(url, init);
  } catch {
    throw new Error('OAuth2 provider request failed.');
  }

  let decoded: unknown;
  try {
    decoded = await response.json();
  } catch {
    decoded = null;
  }
  if (!response.ok || !decoded || typeof decoded !== 'object' || Array.isArray(decoded)) {
    throw new Error('OAuth2 provider returned an invalid response.');
  }
  return decoded as Record<string, unknown>;
}

const providerCache = new Map<string, OAuth2ProviderConfig>();

export async function oauth2ProviderConfig(config: OAuth2Config): Promise<OAuth2ProviderConfig> {
  const cacheKey = [
    config.issuer,
    config.authorizationEndpoint,
    config.tokenEndpoint,
    config.userinfoEndpoint,
  ].join('|');
  const cached = providerCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  let provider: OAuth2ProviderConfig = {
    authorizationEndpoint: config.authorizationEndpoint,
    tokenEndpoint: config.tokenEndpoint,
    userinfoEndpoint: config.userinfoEndpoint,
  };

  if (config.issuer !== '') {
    try {
      const discovery = await oauth2HttpJson(
        `${config.issuer}/.well-known/openid-configuration`,
        'GET'
      );
      provider = {
        authorizationEndpoint:
          typeof discovery.authorization_endpoint === 'string' && discovery.authorization_endpoint
            ? discovery.authorization_endpoint
            : provider.authorizationEndpoint,
        tokenEndpoint:
          typeof discovery.token_endpoint === 'string' && discovery.token_endpoint
            ? discovery.token_endpoint
            : provider.tokenEndpoint,
        userinfoEndpoint:
          typeof discovery.userinfo_endpoint === 'string' && discovery.userinfo_endpoint
            ? discovery.userinfo_endpoint
            : provider.userinfoEndpoint,
      };
    } catch {
      // Explicit endpoints remain a deployable fallback when discovery is temporarily unavailable.
      if (
        provider.authorizationEndpoint === '' ||
        provider.tokenEndpoint === '' ||
        provider.userinfoEndpoint === ''
      ) {
        throw new Error('OAuth2 provider discovery failed.');
      }
    }
  }

  if (provider.authorizationEndpoint === '' || provider.tokenEndpoint === '') {
    throw new Error('OAuth2 authorization and token endpoints are required.');
  }

  providerCache.set(cacheKey, provider);
  return provider;
}

function oauth2RandomString(bytes = 32): string {
  return crypto
    .randomBytes(bytes)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function pkceChallenge(verifier: string): string {
  return crypto
    .createHash('sha256')
    .update(verifier)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function oauth2Start(
  purpose: 'admin' | 'user' = 'admin'
): Promise<{ pending: OAuth2PendingState; authorizationUrl: string }> {
  const pending = createOAuth2PendingState(purpose);
  const authorizationUrl = await oauth2AuthorizationUrl(pending, purpose);
  return { pending, authorizationUrl };
}

/** Backwards-compatible URL-only helper (does not persist state). */
export async function oauth2Begin(purpose: 'admin' | 'user' = 'admin'): Promise<string> {
  const { authorizationUrl } = await oauth2Start(purpose);
  return authorizationUrl;
}

export function createOAuth2PendingState(purpose: 'admin' | 'user'): OAuth2PendingState {
  const config = oauth2Config();
  const redirectUri = oauth2RedirectUri(config, purpose);
  return {
    state: oauth2RandomString(),
    verifier: oauth2RandomString(48),
    createdAt: Math.floor(Date.now() / 1000),
    redirectUri,
    purpose,
  };
}

export async function oauth2AuthorizationUrl(
  pending: {
    state: string;
    verifier: string;
    redirectUri: string;
  },
  purpose: 'admin' | 'user'
): Promise<string> {
  const config = oauth2Config();
  const provider = await oauth2ProviderConfig(config);
  const redirectUri = pending.redirectUri || oauth2RedirectUri(config, purpose);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: redirectUri,
    scope: config.scopes,
    state: pending.state,
    code_challenge: pkceChallenge(pending.verifier),
    code_challenge_method: 'S256',
  });
  return (
    provider.authorizationEndpoint +
    (provider.authorizationEndpoint.includes('?') ? '&' : '?') +
    params.toString()
  );
}

export interface OAuth2LoginParams {
  saved?: {
    state: string;
    verifier: string;
    createdAt: number;
    redirectUri?: string;
    purpose?: 'admin' | 'user';
  } | null;
  query: {
    error?: string;
    code?: string;
    state?: string;
  };
  purpose?: 'admin' | 'user';
}

export async function oauth2Login(params: OAuth2LoginParams): Promise<OAuth2Identity> {
  const { saved, query } = params;
  const purpose = params.purpose ?? saved?.purpose ?? 'admin';

  if (!saved || !saved.state || !saved.verifier || !saved.createdAt) {
    throw new Error('OAuth2 callback state is missing or expired.');
  }
  if (query.error) {
    throw new Error('OAuth2 authorization was not completed.');
  }
  if (!query.code || !query.state) {
    throw new Error('OAuth2 callback is missing required parameters.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (saved.state !== query.state || nowSec - saved.createdAt > OAUTH2_STATE_TTL_SECONDS) {
    throw new Error('OAuth2 state validation failed.');
  }

  const config = oauth2Config();
  const provider = await oauth2ProviderConfig(config);
  const redirectUri = saved.redirectUri || oauth2RedirectUri(config, purpose);

  const tokenBody: Record<string, string> = {
    grant_type: 'authorization_code',
    code: query.code,
    redirect_uri: redirectUri,
    client_id: config.clientId,
    code_verifier: saved.verifier,
  };
  if (config.clientSecret !== '') {
    tokenBody.client_secret = config.clientSecret;
  }

  const token = await oauth2HttpJson(provider.tokenEndpoint, 'POST', tokenBody, {
    'Content-Type': 'application/x-www-form-urlencoded',
  });
  const accessToken = typeof token.access_token === 'string' ? token.access_token : '';
  if (!accessToken) {
    throw new Error('OAuth2 provider did not return an access token.');
  }
  if (provider.userinfoEndpoint === '') {
    throw new Error('OAuth2 userinfo endpoint is required.');
  }

  const identity = await oauth2HttpJson(provider.userinfoEndpoint, 'GET', undefined, {
    Authorization: `Bearer ${accessToken}`,
  });

  // Validate the subject early so callers receive a clear failure.
  oauth2IdentitySubject(identity as OAuth2Identity);
  return identity as OAuth2Identity;
}

export function oauth2List(value: string): string[] {
  return parseCommaList(value);
}

export function oauth2IsAdmin(identity: OAuth2Identity): boolean {
  const config = oauth2Config();
  const email = typeof identity.email === 'string' ? identity.email.trim().toLowerCase() : '';
  const subject = typeof identity.sub === 'string' ? identity.sub : '';

  for (const allowed of oauth2List(config.adminEmails)) {
    if (email !== '' && timingSafeEqualString(allowed.toLowerCase(), email)) {
      return true;
    }
  }
  for (const allowed of oauth2List(config.adminSubjects)) {
    if (subject !== '' && timingSafeEqualString(allowed, subject)) {
      return true;
    }
  }
  return false;
}

function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function oauth2IdentityName(identity: OAuth2Identity): string {
  for (const field of ['email', 'preferred_username', 'name', 'sub'] as const) {
    const val = identity[field];
    if (typeof val === 'string' && val.length > 0) {
      return val;
    }
  }
  return 'oauth2-admin';
}
