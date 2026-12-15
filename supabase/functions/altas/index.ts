// Edge Function `altas` (odd/tasks/altas-responsable.md): a study lead registers worker and
// director accounts. Needs the secret PSEUDONYM_KEY (the same as `seudonimo`); SUPABASE_URL,
// SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase. The service role is
// used only here, on the server, after the caller was checked to be a lead.
// Deploy: supabase functions deploy altas (or paste `node scripts/edge-single-file.mjs altas`
// into the dashboard editor). «Verify JWT» off: the handler checks the caller itself.
import { handleAltas } from '../_shared/altas-handler.js';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const asService = { apikey: serviceKey, authorization: `Bearer ${serviceKey}`, 'content-type': 'application/json' };

/** The caller's own rows of public.members, read with her token (Row Level Security applies). */
async function members(token: string) {
  const res = await fetch(`${url}/rest/v1/members?select=role`, { headers: { apikey: anonKey, authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`members ${res.status}`);
  return await res.json();
}

/** A database function run with the service role; its error message is thrown as is. */
async function rpc(name: string, args: Record<string, unknown>) {
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, { method: 'POST', headers: asService, body: JSON.stringify(args) });
  const data = await res.json().catch(() => ({}));
  // lead_register's own refusals (22023, P0001) are messages for the lead; other errors are not.
  if (!res.ok) throw ['22023', 'P0001'].includes(data?.code) ? new RangeError(data.message) : new Error(`${name} ${res.status}`);
  return data;
}

const service = {
  /** Auth invitation; a 422 (already registered) is passed on so the handler reuses the account. */
  async invite(email: string, redirectTo: string | null) {
    const query = redirectTo ? `?redirect_to=${encodeURIComponent(redirectTo)}` : '';
    const res = await fetch(`${url}/auth/v1/invite${query}`, { method: 'POST', headers: asService, body: JSON.stringify({ email }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data?.msg ?? data?.message ?? `invite ${res.status}`), { status: res.status });
    return { id: data.id ?? data.user?.id };
  },
  userIdByEmail: (email: string) => rpc('user_id_by_email', { p_email: email }),
  register: ({ user, role, school, label, participant }: { user: string, role: string, school: string, label: string | null, participant: string | null }) =>
    rpc('lead_register', { p_user: user, p_role: role, p_school: school, p_label: label, p_participant: participant }),
};

Deno.serve((req: Request) => handleAltas(req, { key: Deno.env.get('PSEUDONYM_KEY') ?? '', members, service }));
