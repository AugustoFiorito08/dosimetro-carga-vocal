// Request handler of the Edge Function `seudonimo` (odd/tasks/cuil-seudonimo-ciuo.md, S3), kept
// apart from Deno.serve so the tests run it in Node. It answers only a signed-in teacher, and only
// with her own pseudonym: the CUIL she types must give the participant code of her account
// (created by the study lead with the same key). Any other CUIL is refused without the code, so
// the function cannot be used to look up somebody else. The CUIL is neither logged nor stored.
import { pseudonymOf } from './pseudonym.js';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
};
const reply = (status, body) => new Response(body === null ? null : JSON.stringify(body), {
  status, headers: { ...CORS, ...(body === null ? {} : { 'content-type': 'application/json' }) },
});

/**
 * @param {Request} req
 * @param {{ key: string, members: (token: string) => Promise<Array<{ role: string, participant_id: string | null }>> }} deps
 *   `members` reads the caller's own rows of public.members with her token (Row Level Security).
 */
export async function handleSeudonimo(req, { key, members }) {
  if (req.method === 'OPTIONS') return reply(204, null);
  if (req.method !== 'POST') return reply(405, { error: 'Usá POST.' });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'Entrá con tu cuenta para registrar el CUIL.' });
  if (!key) return reply(500, { error: 'El servidor no tiene configurada la clave del seudónimo.' });

  let cuil;
  try {
    cuil = (await req.json())?.cuil;
  } catch {
    return reply(400, { error: 'Pedido inválido.' });
  }
  if (typeof cuil !== 'string' && typeof cuil !== 'number') return reply(400, { error: 'Falta el CUIL.' });

  let code;
  try {
    code = await pseudonymOf(key, String(cuil));
  } catch (err) {
    return reply(400, { error: err instanceof RangeError && /CUIL/.test(err.message) ? err.message : 'CUIL inválido.' });
  }

  let rows;
  try {
    rows = await members(token);
  } catch {
    return reply(401, { error: 'Tu sesión venció: entrá de nuevo.' });
  }
  const teacher = (rows ?? []).find((r) => r.role === 'teacher');
  if (!teacher) return reply(403, { error: 'Solo una cuenta de trabajador puede registrar su CUIL.' });
  if (teacher.participant_id !== code) return reply(403, { error: 'El CUIL no corresponde a tu cuenta. Revisalo o consultá al equipo del estudio.' });
  return reply(200, { participantId: code });
}
