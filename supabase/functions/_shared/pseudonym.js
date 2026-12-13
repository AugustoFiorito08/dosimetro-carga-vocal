// Keyed pseudonym of a worker's CUIL (odd/tasks/cuil-seudonimo-ciuo.md, S3). The same CUIL and
// key always give the same code, so a worker's workdays stay linked over the years and can be
// joined with the periodic medical exams (EMP) by whoever holds the key. Without the key the
// code cannot be traced back: CUILs are few enough to try them all, which is why it is an HMAC
// and the key never leaves the server (Supabase secret PSEUDONYM_KEY) and the key custodian.
// Plain JS with Web Crypto, so the Edge Function (Deno), scripts/seudonimo-cuil.mjs and the
// tests (Node) run the same code. Changing the key or the prefix breaks every existing link.

export const MIN_KEY_CHARS = 32;
export const PSEUDONYM_PATTERN = /^T-[0-9A-F]{24}$/;
const DOMAIN = 'vd-cuil-v1:';
const WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** Same check as src/identity/cuit.js (kept in step by tests/cuit.test.js); also for a CUIT. */
export function cuilDigits(value, field = 'CUIL') {
  const digits = String(value ?? '').replace(/[\s.-]/g, '');
  if (!/^\d{11}$/.test(digits)) throw new RangeError(`El ${field} tiene que tener 11 dígitos, sin letras.`);
  const sum = WEIGHTS.reduce((acc, w, i) => acc + w * Number(digits[i]), 0);
  const check = 11 - (sum % 11);
  const expected = check === 11 ? 0 : check;
  if (expected === 10 || expected !== Number(digits[10])) throw new RangeError(`El ${field} no es válido: revisá el dígito verificador (el último).`);
  return digits;
}

/** `T-` and the first 24 hex digits (96 bits) of HMAC-SHA256(key, "vd-cuil-v1:" + CUIL). */
export async function pseudonymOf(key, cuil) {
  if (typeof key !== 'string' || key.length < MIN_KEY_CHARS) throw new RangeError(`the pseudonym key must have at least ${MIN_KEY_CHARS} characters`);
  const digits = cuilDigits(cuil);
  const enc = new TextEncoder();
  const hmacKey = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', hmacKey, enc.encode(DOMAIN + digits)));
  const hex = [...mac.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `T-${hex.toUpperCase()}`;
}
