// Edge Function `seudonimo` (odd/tasks/cuil-seudonimo-ciuo.md, S3): turns the CUIL a signed-in
// worker types into her pseudonym, without storing or logging the CUIL. Deploy:
//   supabase secrets set PSEUDONYM_KEY=<at least 32 random characters, kept by the key custodian>
//   supabase functions deploy seudonimo
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by Supabase. The key must never change: a new
// key gives new codes and breaks the link between old and new workdays and with the EMP.
import { handleSeudonimo } from '../_shared/seudonimo-handler.js';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';

/** The caller's own rows of public.members, read with her token (Row Level Security applies). */
async function members(token: string) {
  const res = await fetch(`${url}/rest/v1/members?select=role,participant_id`, {
    headers: { apikey: anonKey, authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`members ${res.status}`);
  return await res.json();
}

Deno.serve((req: Request) => handleSeudonimo(req, { key: Deno.env.get('PSEUDONYM_KEY') ?? '', members }));
