// Sign-in against Supabase Auth, over its REST API (no SDK; odd/tasks/base-por-roles.md, T2, S6).
// A worker creates her own account with email and password and confirms it from the email
// (odd/tasks/cuenta-email.md, T2, S3); the email link stays for accounts the study lead created,
// and it is asked only for existing users (create_user: false). The link returns to the app with the session in the
// address fragment (implicit flow); the session is kept in this browser and refreshed before it
// expires. rest() reads the database as the signed-in user, so RLS decides what comes back.
import { isSecretKey } from '../store/sync-settings.js';

export const AUTH_STORAGE_KEY = 'dosimetro.auth';
/** Refresh when less than this is left, so a request never leaves with an expired token. */
const REFRESH_MARGIN_MS = 60 * 1000;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Shortest password the app accepts (the Supabase project is set to the same minimum). */
export const MIN_PASSWORD = 8;

export class AuthError extends Error {
  /** @param {'invalid_email' | 'weak_password' | 'exists' | 'invalid_credentials' | 'email_not_confirmed'
   *   | 'invalid_code' | 'same_password' | 'not_allowed' | 'rate_limited' | 'network' | 'expired' | 'server'} code */
  constructor(code, message) {
    super(message ?? code);
    this.code = code;
  }
}

/** Claims of a JWT, or {} when it cannot be read. */
function claims(token) {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const bytes = Uint8Array.from(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '=')), (ch) => ch.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes)); // UTF-8: names with accents («Pérez»)
  } catch {
    return {};
  }
}

/**
 * @param {{ url: string, anonKey: string, fetch?: typeof fetch, storage?: Storage, now?: () => number }} deps
 */
export function createAuthClient({ url, anonKey, fetch = globalThis.fetch, storage = globalThis.localStorage, now = () => Date.now() }) {
  if (anonKey && isSecretKey(anonKey)) throw new RangeError('a secret key never goes to the app: use the public (anon or publishable) key');
  const configured = Boolean(url && anonKey);
  const base = url?.replace(/\/+$/, '');

  const read = () => {
    try {
      const s = JSON.parse(storage?.getItem(AUTH_STORAGE_KEY) ?? 'null');
      return s && typeof s.accessToken === 'string' && typeof s.refreshToken === 'string' ? s : null;
    } catch {
      return null;
    }
  };
  const write = (s) => {
    try {
      if (s) storage?.setItem(AUTH_STORAGE_KEY, JSON.stringify(s));
      else storage?.removeItem(AUTH_STORAGE_KEY);
    } catch {
      // private mode or blocked storage: the session lives only in this page
    }
  };
  let memory = read();

  const toSession = ({ access_token: accessToken, refresh_token: refreshToken, expires_in: expiresIn }) => {
    const c = claims(accessToken);
    return { accessToken, refreshToken, expiresAt: now() + Number(expiresIn) * 1000, userId: c.sub ?? null, email: c.email ?? null, name: c.user_metadata?.name ?? null };
  };

  async function call(path, init) {
    try {
      return await fetch(`${base}${path}`, init);
    } catch {
      throw new AuthError('network', 'no connection');
    }
  }
  const body = async (res) => {
    try {
      return await res.json();
    } catch {
      return {};
    }
  };

  const address = (email) => {
    const a = String(email ?? '').trim().toLowerCase();
    if (!EMAIL.test(a)) throw new AuthError('invalid_email', 'not an email address');
    return a;
  };
  const post = (path, payload) => call(path, {
    method: 'POST',
    headers: { apikey: anonKey, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  /** The AuthError for a failed answer; `known` maps Supabase error codes to ours. */
  const failure = async (res, known = {}) => {
    const data = await body(res);
    const code = data.error_code ?? data.error; // older GoTrue answers { error: 'invalid_grant' }
    if (res.status === 429) return new AuthError('rate_limited', code ?? 'too many requests');
    if (res.status >= 500) return new AuthError('server', `status ${res.status}`);
    return new AuthError(known[code] ?? 'not_allowed', code ?? `status ${res.status}`);
  };
  const keep = (data) => {
    memory = toSession(data);
    write(memory);
    return memory;
  };

  async function refresh(current) {
    const res = await call('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      headers: { apikey: anonKey, 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: current.refreshToken }),
    });
    if (!res.ok) {
      if (res.status >= 500) throw new AuthError('server', `refresh failed (${res.status})`);
      memory = null;
      write(null); // revoked, used or expired: sign in again
      return null;
    }
    memory = toSession(await body(res));
    write(memory);
    return memory;
  }

  return {
    configured,

    /**
     * Creates an account. Resolves to { confirm: true } when the project asks her to confirm the
     * address first (the email links back to `redirectTo`), or to { session } when it does not.
     * Her name, when given, is kept in the account (user metadata) and comes back in the session.
     */
    async signUp(email, password, redirectTo, { name } = {}) {
      const a = address(email);
      if (String(password ?? '').length < MIN_PASSWORD) throw new AuthError('weak_password', `at least ${MIN_PASSWORD} characters`);
      const who = String(name ?? '').trim();
      const res = await post(`/auth/v1/signup?redirect_to=${encodeURIComponent(redirectTo)}`, { email: a, password, ...(who ? { data: { name: who } } : {}) });
      if (!res.ok) throw await failure(res, { weak_password: 'weak_password', user_already_exists: 'exists', email_exists: 'exists' });
      const data = await body(res);
      if (data.access_token) return { session: keep(data) };
      // An address already confirmed comes back as a user with no identities (no email is sent).
      if (Array.isArray(data.identities) && data.identities.length === 0) throw new AuthError('exists', 'already registered');
      return { confirm: true };
    },

    /** Signs in with email and password; resolves to the session. */
    async signIn(email, password) {
      const a = address(email);
      if (!password) throw new AuthError('invalid_credentials', 'no password');
      const res = await post('/auth/v1/token?grant_type=password', { email: a, password });
      if (!res.ok) throw await failure(res, { invalid_credentials: 'invalid_credentials', invalid_grant: 'invalid_credentials', email_not_confirmed: 'email_not_confirmed' });
      return keep(await body(res));
    },

    /** Sends the password recovery email, with a 6-digit code (odd/tasks/cuenta-email.md, S7). */
    async requestRecovery(email) {
      const res = await post('/auth/v1/recover', { email: address(email) });
      if (!res.ok) throw await failure(res);
    },

    /** Checks the recovery code; resolves to a session that may set the new password. */
    async verifyRecovery(email, code) {
      const token = String(code ?? '').replace(/\s/g, '');
      if (!/^\d{6}$/.test(token)) throw new AuthError('invalid_code', 'six digits');
      const res = await post('/auth/v1/verify', { type: 'recovery', email: address(email), token });
      if (!res.ok) {
        const error = await failure(res);
        throw error.code === 'rate_limited' || error.code === 'server' ? error : new AuthError('invalid_code', error.message);
      }
      return keep(await body(res));
    },

    /** Sets a new password for the signed-in account (after verifyRecovery). */
    async updatePassword(password) {
      if (String(password ?? '').length < MIN_PASSWORD) throw new AuthError('weak_password', `at least ${MIN_PASSWORD} characters`);
      const current = await this.session();
      if (!current) throw new AuthError('expired', 'sign in again');
      const res = await call('/auth/v1/user', {
        method: 'PUT',
        headers: { apikey: anonKey, authorization: `Bearer ${current.accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) throw await failure(res, { weak_password: 'weak_password', same_password: 'same_password' });
    },

    /** Sends the account confirmation email again. */
    async resendConfirmation(email, redirectTo) {
      const res = await post(`/auth/v1/resend?redirect_to=${encodeURIComponent(redirectTo)}`, { type: 'signup', email: address(email) });
      if (!res.ok) throw await failure(res);
    },

    /** Sends the sign-in link to an existing user's email. */
    async requestLink(email, redirectTo) {
      const address = String(email ?? '').trim().toLowerCase();
      if (!EMAIL.test(address)) throw new AuthError('invalid_email', 'not an email address');
      const res = await call(`/auth/v1/otp?redirect_to=${encodeURIComponent(redirectTo)}`, {
        method: 'POST',
        headers: { apikey: anonKey, 'content-type': 'application/json' },
        body: JSON.stringify({ email: address, create_user: false }),
      });
      if (res.ok) return;
      if (res.status === 429) throw new AuthError('rate_limited', 'too many links requested');
      if (res.status >= 500) throw new AuthError('server', `link request failed (${res.status})`);
      throw new AuthError('not_allowed', (await body(res)).error_code ?? `status ${res.status}`);
    },

    /**
     * The session (or the error) carried by the address fragment the link returned to; null when
     * the fragment is not a sign-in return. The caller removes the fragment from the address.
     */
    consumeRedirect(hash) {
      const params = new URLSearchParams(String(hash ?? '').replace(/^#/, ''));
      if (params.get('error') || params.get('error_code')) {
        return { error: { code: params.get('error_code') ?? params.get('error'), description: params.get('error_description') ?? '' } };
      }
      if (!params.get('access_token') || !params.get('refresh_token')) return null;
      memory = toSession({ access_token: params.get('access_token'), refresh_token: params.get('refresh_token'), expires_in: params.get('expires_in') ?? 3600 });
      write(memory);
      return { session: memory };
    },

    /** Whether a session is kept on this device, without refreshing it (works offline). */
    hasSession() {
      return Boolean(memory ?? read());
    },

    /** The current session, refreshed when about to expire; null when signed out. */
    async session() {
      const current = memory ?? read();
      if (!current) return null;
      if (current.expiresAt - now() > REFRESH_MARGIN_MS) return current;
      return refresh(current);
    },

    /** Ends the session on the server when it can, and always on this device. */
    async signOut() {
      const current = memory ?? read();
      memory = null;
      write(null);
      if (!current) return;
      try {
        await call('/auth/v1/logout', { method: 'POST', headers: { apikey: anonKey, authorization: `Bearer ${current.accessToken}` } });
      } catch {
        // offline: the token expires on its own
      }
    },

    /** GET or POST on the database REST API as the signed-in user; resolves to the JSON body. */
    async rest(path, { method = 'GET', body: payload, headers = {} } = {}) {
      const current = await this.session();
      if (!current) throw new AuthError('expired', 'sign in again');
      const res = await call(`/rest/v1/${path}`, {
        method,
        headers: { apikey: anonKey, authorization: `Bearer ${current.accessToken}`, 'content-type': 'application/json', ...headers },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      });
      const data = await body(res);
      if (!res.ok) throw Object.assign(new AuthError(res.status === 401 ? 'expired' : 'server', data.message ?? `status ${res.status}`), { status: res.status, pgCode: data.code });
      return data;
    },

    /** POST to an Edge Function as the signed-in user; its `error` field becomes the message. */
    async fn(name, payload) {
      const current = await this.session();
      if (!current) throw new AuthError('expired', 'sign in again');
      const res = await call(`/functions/v1/${name}`, {
        method: 'POST',
        headers: { apikey: anonKey, authorization: `Bearer ${current.accessToken}`, 'content-type': 'application/json' },
        body: JSON.stringify(payload ?? {}),
      });
      const data = await body(res);
      if (!res.ok) throw Object.assign(new AuthError(res.status === 401 ? 'expired' : 'server', data.error ?? data.message ?? `status ${res.status}`), { status: res.status });
      return data;
    },
  };
}
