// Sign-in with an email link against Supabase Auth, and the screens each role may open
// (odd/tasks/base-por-roles.md, T2, S2, S3, S6).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { AUTH_STORAGE_KEY, AuthError, createAuthClient } from '../src/auth/supabase-auth.js';
import { accessFromMembers, allowedBoards, loadAccess, roleLabel } from '../src/auth/access.js';

const URL_OK = 'https://demo.supabase.co';
const ANON = 'sb_publishable_abcdefghijklmnopqrstuvwxyz';

function memoryStorage() {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)), removeItem: (k) => map.delete(k), map };
}

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64url({ alg: 'HS256' })}.${b64url(claims)}.sig`;
const USER = '00000000-0000-4000-8000-000000000001';

/** fetch double: records every call and answers from a queue of [status, body]. */
function fakeFetch(...answers) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
    const [status, body] = answers.shift() ?? [200, {}];
    if (status === 'offline') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, calls };
}

const client = (fetch, { storage = memoryStorage(), now = () => Date.UTC(2026, 10, 27, 12) } = {}) =>
  ({ storage, auth: createAuthClient({ url: URL_OK, anonKey: ANON, fetch, storage, now }) });

describe('email link sign-in (Supabase Auth over REST)', () => {
  it('asks for a link only for existing users, with the app as the return address', async () => {
    const f = fakeFetch([200, {}]);
    const { auth } = client(f.fetch);
    await auth.requestLink('  Docente@Escuela.edu.ar ', 'https://app.example/public/index.html');
    assert.equal(f.calls[0].url, `${URL_OK}/auth/v1/otp?redirect_to=${encodeURIComponent('https://app.example/public/index.html')}`);
    assert.equal(f.calls[0].init.method, 'POST');
    assert.equal(f.calls[0].init.headers.apikey, ANON);
    assert.deepEqual(f.calls[0].body, { email: 'docente@escuela.edu.ar', create_user: false });
  });

  it('explains why a link could not be sent', async () => {
    const reasons = async (answer) => {
      const { auth } = client(fakeFetch(answer).fetch);
      try {
        await auth.requestLink('a@b.co', 'https://app.example/');
        return 'sent';
      } catch (error) {
        assert.ok(error instanceof AuthError);
        return error.code;
      }
    };
    assert.equal(await reasons([422, { error_code: 'otp_disabled' }]), 'not_allowed');
    assert.equal(await reasons([400, { error_code: 'user_not_found' }]), 'not_allowed');
    assert.equal(await reasons([429, {}]), 'rate_limited');
    assert.equal(await reasons(['offline']), 'network');
    const { auth } = client(fakeFetch().fetch);
    await assert.rejects(auth.requestLink('no es un correo', 'https://app.example/'), (e) => e.code === 'invalid_email');
  });

  it('takes the session from the link it returns to and clears it from the address', async () => {
    const { auth, storage } = client(fakeFetch().fetch);
    const token = jwt({ sub: USER, email: 'docente@escuela.edu.ar', exp: 2_000_000_000 });
    const got = auth.consumeRedirect(`#access_token=${token}&expires_in=3600&refresh_token=r1&token_type=bearer&type=magiclink`);
    assert.equal(got.session.userId, USER);
    assert.equal(got.session.email, 'docente@escuela.edu.ar');
    assert.equal(got.session.expiresAt, Date.UTC(2026, 10, 27, 12) + 3600 * 1000);
    assert.equal(JSON.parse(storage.getItem(AUTH_STORAGE_KEY)).refreshToken, 'r1');
    assert.deepEqual(await auth.session(), got.session);
  });

  it('reports an expired or used link and ignores unrelated addresses', () => {
    const { auth, storage } = client(fakeFetch().fetch);
    const got = auth.consumeRedirect('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
    assert.deepEqual(got.error, { code: 'otp_expired', description: 'Email link is invalid or has expired' });
    assert.equal(auth.consumeRedirect(''), null);
    assert.equal(auth.consumeRedirect('#tab=analytics'), null);
    assert.equal(storage.getItem(AUTH_STORAGE_KEY), null);
  });

  it('refreshes a session about to expire, and forgets one the server no longer accepts', async () => {
    let clock = Date.UTC(2026, 10, 27, 12);
    const storage = memoryStorage();
    const token2 = jwt({ sub: USER, email: 'docente@escuela.edu.ar' });
    const f = fakeFetch([200, { access_token: token2, refresh_token: 'r2', expires_in: 3600 }], [400, { error_code: 'refresh_token_not_found' }]);
    const auth = createAuthClient({ url: URL_OK, anonKey: ANON, fetch: f.fetch, storage, now: () => clock });
    auth.consumeRedirect(`#access_token=${jwt({ sub: USER })}&expires_in=3600&refresh_token=r1&token_type=bearer`);
    clock += 3590 * 1000; // ten seconds left
    const s = await auth.session();
    assert.equal(f.calls[0].url, `${URL_OK}/auth/v1/token?grant_type=refresh_token`);
    assert.deepEqual(f.calls[0].body, { refresh_token: 'r1' });
    assert.equal(s.refreshToken, 'r2');
    clock += 3600 * 1000;
    assert.equal(await auth.session(), null);
    assert.equal(storage.getItem(AUTH_STORAGE_KEY), null);
  });

  it('keeps the session when the refresh fails for lack of network', async () => {
    let clock = Date.UTC(2026, 10, 27, 12);
    const f = fakeFetch(['offline']);
    const auth = createAuthClient({ url: URL_OK, anonKey: ANON, fetch: f.fetch, storage: memoryStorage(), now: () => clock });
    auth.consumeRedirect(`#access_token=${jwt({ sub: USER })}&expires_in=3600&refresh_token=r1`);
    clock += 3590 * 1000;
    await assert.rejects(auth.session(), (e) => e.code === 'network');
    clock -= 3590 * 1000;
    assert.ok(await auth.session(), 'still there for the next try');
  });

  it('signs out on the server and on the device, even offline', async () => {
    const f = fakeFetch(['offline']);
    const { auth, storage } = client(f.fetch);
    auth.consumeRedirect(`#access_token=${jwt({ sub: USER })}&expires_in=3600&refresh_token=r1`);
    await auth.signOut();
    assert.equal(f.calls[0].url, `${URL_OK}/auth/v1/logout`);
    assert.match(f.calls[0].init.headers.authorization, /^Bearer /);
    assert.equal(storage.getItem(AUTH_STORAGE_KEY), null);
    assert.equal(await auth.session(), null);
  });

  it('reads the database with the public key and the user token', async () => {
    const f = fakeFetch([200, [{ role: 'teacher' }]]);
    const { auth } = client(f.fetch);
    const token = jwt({ sub: USER });
    auth.consumeRedirect(`#access_token=${token}&expires_in=3600&refresh_token=r1`);
    const rows = await auth.rest('members?select=role');
    assert.deepEqual(rows, [{ role: 'teacher' }]);
    assert.equal(f.calls[0].url, `${URL_OK}/rest/v1/members?select=role`);
    assert.equal(f.calls[0].init.headers.apikey, ANON);
    assert.equal(f.calls[0].init.headers.authorization, `Bearer ${token}`);
  });

  it('calls an Edge Function with the user token and reports its error message', async () => {
    const f = fakeFetch([200, { participantId: 'T-ABC' }], [403, { error: 'El CUIL no corresponde a tu cuenta.' }]);
    const { auth } = client(f.fetch);
    const token = jwt({ sub: USER });
    auth.consumeRedirect(`#access_token=${token}&expires_in=3600&refresh_token=r1`);
    assert.deepEqual(await auth.fn('seudonimo', { cuil: '20123456786' }), { participantId: 'T-ABC' });
    assert.equal(f.calls[0].url, `${URL_OK}/functions/v1/seudonimo`);
    assert.equal(f.calls[0].init.method, 'POST');
    assert.equal(f.calls[0].init.headers.authorization, `Bearer ${token}`);
    assert.deepEqual(f.calls[0].body, { cuil: '20123456786' });
    await assert.rejects(auth.fn('seudonimo', { cuil: '1' }), (e) => e.status === 403 && /no corresponde/.test(e.message));
  });

  it('is not configured without a url and public key, and refuses a secret key', () => {
    assert.equal(createAuthClient({ url: '', anonKey: '' }).configured, false);
    assert.throws(() => createAuthClient({ url: URL_OK, anonKey: 'sb_secret_abcdefghijklmnopqrstuvwxyz' }), /secret/);
    const { auth } = client(fakeFetch().fetch);
    assert.equal(auth.configured, true);
  });
});

// Email and password (odd/tasks/cuenta-email.md, T2, S2, S3): each person creates her own account.
describe('email and password accounts (Supabase Auth over REST)', () => {
  const SESSION = { access_token: jwt({ sub: USER, email: 'ana@correo.com' }), refresh_token: 'r1', expires_in: 3600 };
  const failure = async (run) => {
    try {
      await run();
      return 'ok';
    } catch (error) {
      assert.ok(error instanceof AuthError);
      return error.code;
    }
  };

  it('creates an account with the app as the return address of the confirmation email', async () => {
    const f = fakeFetch([200, { id: USER, email: 'ana@correo.com', confirmation_sent_at: '2026-12-18T10:00:00Z' }]);
    const { auth, storage } = client(f.fetch);
    const got = await auth.signUp('  Ana@Correo.com ', 'una clave larga', 'https://app.example/public/index.html');
    assert.equal(f.calls[0].url, `${URL_OK}/auth/v1/signup?redirect_to=${encodeURIComponent('https://app.example/public/index.html')}`);
    assert.equal(f.calls[0].init.method, 'POST');
    assert.equal(f.calls[0].init.headers.apikey, ANON);
    assert.deepEqual(f.calls[0].body, { email: 'ana@correo.com', password: 'una clave larga' });
    assert.deepEqual(got, { confirm: true });
    assert.equal(storage.getItem(AUTH_STORAGE_KEY), null, 'no session until she confirms');
  });

  it('is signed in at once when the project does not ask for confirmation', async () => {
    const { auth } = client(fakeFetch([200, SESSION]).fetch);
    const got = await auth.signUp('ana@correo.com', 'una clave larga', 'https://app.example/');
    assert.equal(got.session.userId, USER);
    assert.equal((await auth.session()).email, 'ana@correo.com');
  });

  it('explains why an account could not be created', async () => {
    const sign = (answer, email = 'a@b.co', password = 'una clave larga') =>
      failure(() => client(fakeFetch(answer).fetch).auth.signUp(email, password, 'https://app.example/'));
    assert.equal(await sign([200, {}], 'no es un correo'), 'invalid_email');
    assert.equal(await sign([200, {}], 'a@b.co', 'corta'), 'weak_password');
    assert.equal(await sign([422, { error_code: 'weak_password' }]), 'weak_password');
    assert.equal(await sign([422, { error_code: 'user_already_exists' }]), 'exists');
    assert.equal(await sign([200, { id: USER, identities: [] }]), 'exists', 'Supabase hides a confirmed address behind an empty user');
    assert.equal(await sign([422, { error_code: 'signup_disabled' }]), 'not_allowed');
    assert.equal(await sign([429, { error_code: 'over_email_send_rate_limit' }]), 'rate_limited');
    assert.equal(await sign([500, {}]), 'server');
    assert.equal(await sign(['offline']), 'network');
  });

  it('signs in with email and password and keeps the session', async () => {
    const f = fakeFetch([200, SESSION]);
    const { auth, storage } = client(f.fetch);
    const s = await auth.signIn(' Ana@Correo.com', 'una clave larga');
    assert.equal(f.calls[0].url, `${URL_OK}/auth/v1/token?grant_type=password`);
    assert.deepEqual(f.calls[0].body, { email: 'ana@correo.com', password: 'una clave larga' });
    assert.equal(s.userId, USER);
    assert.equal(JSON.parse(storage.getItem(AUTH_STORAGE_KEY)).refreshToken, 'r1');
  });

  it('explains why she could not sign in', async () => {
    const enter = (answer, email = 'a@b.co', password = 'una clave larga') =>
      failure(() => client(fakeFetch(answer).fetch).auth.signIn(email, password));
    assert.equal(await enter([200, {}], 'no es un correo'), 'invalid_email');
    assert.equal(await enter([200, {}], 'a@b.co', ''), 'invalid_credentials');
    assert.equal(await enter([400, { error_code: 'invalid_credentials' }]), 'invalid_credentials');
    assert.equal(await enter([400, { error_code: 'email_not_confirmed' }]), 'email_not_confirmed');
    assert.equal(await enter([429, {}]), 'rate_limited');
    assert.equal(await enter([502, {}]), 'server');
    assert.equal(await enter(['offline']), 'network');
  });

  it('keeps the name she gives in the account, and reads it back from the session', async () => {
    const f = fakeFetch([200, { access_token: jwt({ sub: USER, email: 'ana@correo.com', user_metadata: { name: 'Ana Pérez' } }), refresh_token: 'r1', expires_in: 3600 }]);
    const { auth } = client(f.fetch);
    const got = await auth.signUp('ana@correo.com', 'una clave larga', 'https://app.example/', { name: '  Ana Pérez ' });
    assert.deepEqual(f.calls[0].body, { email: 'ana@correo.com', password: 'una clave larga', data: { name: 'Ana Pérez' } });
    assert.equal(got.session.name, 'Ana Pérez');
  });

  it('recovers the password with a 6-digit code from the email, then saves the new one', async () => {
    const f = fakeFetch([200, {}], [200, SESSION], [200, { id: USER }]);
    const { auth } = client(f.fetch);
    await auth.requestRecovery(' Ana@correo.com');
    assert.equal(f.calls[0].url, `${URL_OK}/auth/v1/recover`);
    assert.deepEqual(f.calls[0].body, { email: 'ana@correo.com' });
    const s = await auth.verifyRecovery('ana@correo.com', ' 482 916 ');
    assert.equal(f.calls[1].url, `${URL_OK}/auth/v1/verify`);
    assert.deepEqual(f.calls[1].body, { type: 'recovery', email: 'ana@correo.com', token: '482916' });
    assert.equal(s.userId, USER);
    await auth.updatePassword('otra clave larga');
    assert.equal(f.calls[2].url, `${URL_OK}/auth/v1/user`);
    assert.equal(f.calls[2].init.method, 'PUT');
    assert.equal(f.calls[2].init.headers.authorization, `Bearer ${SESSION.access_token}`);
    assert.deepEqual(f.calls[2].body, { password: 'otra clave larga' });
  });

  it('explains why the code or the new password were not accepted', async () => {
    const verify = (answer, token = '482916') => failure(() => client(fakeFetch(answer).fetch).auth.verifyRecovery('a@b.co', token));
    assert.equal(await verify([200, {}], '12345'), 'invalid_code');
    assert.equal(await verify([403, { error_code: 'otp_expired' }]), 'invalid_code');
    assert.equal(await verify(['offline']), 'network');
    assert.equal(await failure(() => client(fakeFetch([429, {}]).fetch).auth.requestRecovery('a@b.co')), 'rate_limited');
    assert.equal(await failure(() => client(fakeFetch().fetch).auth.updatePassword('corta')), 'weak_password');
    assert.equal(await failure(() => client(fakeFetch().fetch).auth.updatePassword('una clave larga')), 'expired', 'needs the session from the code');
    const f = fakeFetch([200, SESSION], [422, { error_code: 'same_password' }]);
    const { auth } = client(f.fetch);
    await auth.verifyRecovery('a@b.co', '482916');
    assert.equal(await failure(() => auth.updatePassword('una clave larga')), 'same_password');
  });

  it('knows a session is kept on this device without asking the server (offline at start)', async () => {
    const { auth } = client(fakeFetch([200, SESSION]).fetch);
    assert.equal(auth.hasSession(), false);
    await auth.signIn('ana@correo.com', 'una clave larga');
    assert.equal(auth.hasSession(), true);
  });

  it('sends the confirmation email again', async () => {
    const f = fakeFetch([200, {}]);
    const { auth } = client(f.fetch);
    await auth.resendConfirmation('Ana@correo.com', 'https://app.example/');
    assert.equal(f.calls[0].url, `${URL_OK}/auth/v1/resend?redirect_to=${encodeURIComponent('https://app.example/')}`);
    assert.deepEqual(f.calls[0].body, { type: 'signup', email: 'ana@correo.com' });
    assert.equal(await failure(() => client(fakeFetch([429, {}]).fetch).auth.resendConfirmation('a@b.co', 'https://app.example/')), 'rate_limited');
  });
});

describe('screens by role', () => {
  const teacher = { role: 'teacher', school_id: 'E1', participant_id: 'P1' };
  const director = { role: 'director', school_id: 'E1', participant_id: null };
  const analystE2 = { role: 'analyst', school_id: 'E2', participant_id: null };
  const analystAll = { role: 'analyst', school_id: null, participant_id: null };

  it('reads the roles of the signed-in person', () => {
    assert.deepEqual(accessFromMembers([]), { signedIn: true, roles: [], teacher: null, directorSchools: [], analyst: null, lead: false });
    const a = accessFromMembers([teacher, director, analystE2]);
    assert.deepEqual(a.roles, ['teacher', 'director', 'analyst']);
    assert.deepEqual(a.teacher, { participantId: 'P1', schoolId: 'E1' });
    assert.deepEqual(a.directorSchools, ['E1']);
    assert.deepEqual(a.analyst, { allSchools: false, schools: ['E2'] });
    assert.deepEqual(accessFromMembers([analystE2, analystAll]).analyst, { allSchools: true, schools: ['E2'] });
  });

  it('measuring, the score and Mi jornada for everyone; Dirección for directors and analysts; Analítica only for analysts', () => {
    const boards = (rows) => [...allowedBoards(rows === null ? null : accessFromMembers(rows))].sort();
    const own = ['live', 'score', 'teacher'];
    assert.deepEqual(boards(null), own, 'signed out');
    assert.deepEqual(boards([]), own, 'signed in without a role');
    assert.deepEqual(boards([teacher]), own);
    assert.deepEqual(boards([director]), [...own, 'director'].sort());
    assert.deepEqual(boards([analystE2]), [...own, 'analytics', 'director'].sort());
  });

  it('«Altas» only for a study lead (odd/tasks/altas-responsable.md, S1)', () => {
    const lead = { role: 'lead', school_id: null, participant_id: null };
    const boards = (rows) => [...allowedBoards(accessFromMembers(rows))].sort();
    assert.equal(accessFromMembers([lead]).lead, true);
    assert.deepEqual(boards([lead]), ['altas', 'live', 'score', 'teacher']);
    for (const rows of [[teacher], [director], [analystAll]]) assert.ok(!boards(rows).includes('altas'));
    assert.equal(roleLabel(accessFromMembers([lead])), 'Responsable del estudio');
    assert.equal(roleLabel(accessFromMembers([lead, analystAll])), 'Responsable del estudio · Análisis (todos los lugares de trabajo)');
  });

  it('names the role in plain words', () => {
    assert.equal(roleLabel(accessFromMembers([teacher])), 'Participante P1');
    assert.equal(roleLabel(accessFromMembers([director])), 'Dirección E1');
    assert.equal(roleLabel(accessFromMembers([analystAll])), 'Análisis (todos los lugares de trabajo)');
    assert.equal(roleLabel(accessFromMembers([analystE2])), 'Análisis E2');
    assert.equal(roleLabel(accessFromMembers([])), 'Sin rol asignado');
  });

  it('loads the roles through the signed-in session', async () => {
    const calls = [];
    const auth = { rest: async (path) => { calls.push(path); return [teacher]; } };
    const a = await loadAccess(auth);
    assert.deepEqual(calls, ['members?select=role,school_id,participant_id']);
    assert.deepEqual(a.teacher, { participantId: 'P1', schoolId: 'E1' });
  });
});
