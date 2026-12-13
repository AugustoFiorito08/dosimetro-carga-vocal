// Request handler of the Edge Function `altas` (odd/tasks/altas-responsable.md, S1-S4), kept apart
// from Deno.serve so the tests run it in Node. Only a signed-in study lead («responsable») may call
// it. Each row is checked on its own; for the rows that pass, the email is invited (or the account
// already in Auth is reused), the CUIL becomes its pseudonym and public.lead_register writes the
// workplace, the code and the role. The answer has one result per row and never the CUIL or code.
//
// API format (also what the screen sends), POST with the lead's token:
//   { "format": "vd-altas/1", "redirectTo": "https://…/public/index.html",
//     "rows": [{ "email": "…", "cuil": "20-12345678-6", "cuit": "30-70707070-2",
//                "workplace": "optional name", "role": "worker" | "director" }] }
// Answer: { "format": "vd-altas-result/1", "results": [{ "row": 1, "email": "…",
//           "status": "created" | "exists" | "error", "message": "…" }] }
import { cuilDigits, pseudonymOf } from './pseudonym.js';

export const MAX_ROWS = 200;
const ROLES = { worker: 'teacher', director: 'director' };
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
};
const reply = (status, body) => new Response(body === null ? null : JSON.stringify(body), {
  status, headers: { ...CORS, ...(body === null ? {} : { 'content-type': 'application/json' }) },
});

/** Where the invitation link returns: an https page, or localhost while developing; else none. */
function safeRedirect(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname)) ? url.href : null;
  } catch {
    return null;
  }
}

/** The row checked and normalized, or a RangeError with the message for the lead. */
async function checkRow(raw, key) {
  const email = String(raw?.email ?? '').trim().toLowerCase();
  if (!EMAIL.test(email)) throw new RangeError('El correo no es válido.');
  const role = ROLES[String(raw?.role ?? '').trim().toLowerCase()];
  if (!role) throw new RangeError('El rol tiene que ser trabajador o direccion.');
  const school = cuilDigits(raw?.cuit, 'CUIT');
  const label = String(raw?.workplace ?? '').trim().slice(0, 120) || null;
  const cuil = String(raw?.cuil ?? '').trim();
  if (role === 'director') {
    if (cuil) throw new RangeError('Una dirección no lleva CUIL: dejá la columna vacía.');
    return { email, role, school, label, participant: null };
  }
  if (!cuil) throw new RangeError('Falta el CUIL del trabajador.');
  return { email, role, school, label, participant: await pseudonymOf(key, cuil) };
}

/**
 * @param {Request} req
 * @param {{ key: string,
 *   members: (token: string) => Promise<Array<{ role: string }>>,
 *   service: { invite: (email: string, redirectTo: string | null) => Promise<{ id: string }>,
 *     userIdByEmail: (email: string) => Promise<string | null>,
 *     register: (args: { user: string, role: string, school: string, label: string | null, participant: string | null }) => Promise<'created' | 'exists'> } }} deps
 */
export async function handleAltas(req, { key, members, service }) {
  if (req.method === 'OPTIONS') return reply(204, null);
  if (req.method !== 'POST') return reply(405, { error: 'Usá POST.' });
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return reply(401, { error: 'Entrá con tu cuenta de responsable.' });
  if (!key) return reply(500, { error: 'El servidor no tiene configurada la clave del seudónimo.' });

  let caller;
  try {
    caller = await members(token);
  } catch {
    return reply(401, { error: 'Tu sesión venció: entrá de nuevo.' });
  }
  if (!(caller ?? []).some((r) => r.role === 'lead')) return reply(403, { error: 'Solo un responsable del estudio puede dar de alta cuentas.' });

  let body;
  try {
    body = await req.json();
  } catch {
    return reply(400, { error: 'Pedido inválido.' });
  }
  if (body?.format !== 'vd-altas/1' || !Array.isArray(body.rows) || !body.rows.length) return reply(400, { error: 'El pedido tiene que ser vd-altas/1 con al menos una fila.' });
  if (body.rows.length > MAX_ROWS) return reply(413, { error: `Hasta ${MAX_ROWS} filas por envío.` });
  const redirectTo = safeRedirect(body.redirectTo);

  const seen = new Set();
  const results = [];
  for (const [i, raw] of body.rows.entries()) {
    const row = i + 1;
    let email = String(raw?.email ?? '').trim().toLowerCase();
    try {
      const r = await checkRow(raw, key);
      email = r.email;
      if (seen.has(email)) throw new RangeError('Correo repetido en este envío: va una sola fila por persona.');
      seen.add(email);
      let user;
      let invited = false;
      try {
        user = (await service.invite(email, redirectTo)).id;
        invited = true;
      } catch (err) {
        if (err?.status !== 422) throw new RangeError('No se pudo enviar la invitación por correo. Probá de nuevo en un rato.');
        user = await service.userIdByEmail(email);
        if (!user) throw new RangeError('No se pudo encontrar la cuenta de ese correo.');
      }
      const status = await service.register({ user, role: r.role, school: r.school, label: r.label, participant: r.participant });
      results.push({
        row, email, status,
        message: status === 'exists' ? 'Ya estaba dada de alta.' : invited ? 'Alta hecha: se envió la invitación por correo.' : 'Alta hecha: ya tenía cuenta, entra con su correo.',
      });
    } catch (err) {
      // Only the checks' own messages reach the lead; anything else (database internals) stays generic.
      results.push({ row, email, status: 'error', message: err instanceof RangeError && err.message ? err.message : 'No se pudo dar de alta. Revisá la fila o probá de nuevo.' });
    }
  }
  return reply(200, { format: 'vd-altas-result/1', results });
}
