// Argentine CUIL / CUIT (odd/tasks/cuil-seudonimo-ciuo.md, S1): 11 digits, the last one a
// modulo-11 check digit. The worker's CUIL is never stored (S3): the app sends it once to the
// server, which answers with a pseudonym. The CUIT of the contract is stored as the workplace code.
// The Edge Function keeps its own copy of this check (supabase/functions/_shared/pseudonym.js),
// because the server bundle cannot import from src/; tests/cuit.test.js keeps both in step.

const WEIGHTS = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];

/** Drops dashes, dots and spaces; anything else is kept, so letters still fail the check. */
export const normalizeCuit = (value) => String(value ?? '').replace(/[\s.-]/g, '');

/** What a CUIL or CUIT field keeps while typing or pasting: digits only, at most 11
 * (odd/tasks/codes-input-rules.md, S1: no dashes, spaces or slashes). */
export const digitsOnly = (value) => String(value ?? '').replace(/\D/g, '').slice(0, 11);

/** True for 11 digits whose last one is the right check digit. */
export function isValidCuit(value) {
  const digits = normalizeCuit(value);
  if (!/^\d{11}$/.test(digits)) return false;
  const sum = WEIGHTS.reduce((acc, w, i) => acc + w * Number(digits[i]), 0);
  const check = 11 - (sum % 11);
  const expected = check === 11 ? 0 : check;
  return expected !== 10 && expected === Number(digits[10]);
}

/** The 11 digits, or a RangeError naming the field and the reason (in the app's language). */
export function validateCuit(value, field = 'CUIT') {
  const digits = normalizeCuit(value);
  if (!/^\d{11}$/.test(digits)) throw new RangeError(`El ${field} tiene que tener 11 dígitos numéricos, sin guiones, espacios ni barras.`);
  if (!isValidCuit(digits)) throw new RangeError(`El ${field} no es válido: revisá el dígito verificador (el último).`);
  return digits;
}
