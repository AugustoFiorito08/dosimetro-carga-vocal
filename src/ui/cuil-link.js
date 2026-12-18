// «CUIL Trabajador» (odd/tasks/cuil-seudonimo-ciuo.md, S1, S3): the worker types her CUIL; once it
// has 11 digits and a right check digit the app asks the server for her pseudonym and keeps only
// that code (in the hidden participant field, remembered on the phone like the other codes). The
// CUIL is cleared from the field as soon as it is linked, and is never stored or sent elsewhere.
import { normalizeCuit, validateCuit } from '../identity/cuit.js';

/** A worker's code: the CUIL pseudonym (T-) or the random code of her own account (U-, odd/tasks/cuenta-email.md). */
export const LINKED_PATTERN = /^[TU]-[0-9A-F]{24}$/;

export const CUIL_TEXT = Object.freeze({
  ask: 'Escribí tu CUIL: 11 dígitos, solo números.',
  linked: 'CUIL vinculado. El CUIL no se guarda: queda solo un código seudónimo. Para cambiarlo, escribí otro CUIL.',
  checking: 'Verificando tu CUIL con el servidor…',
  signIn: 'Para vincular tu CUIL entrá con tu cuenta (botón «Entrar»).',
  offline: 'Sin conexión: el CUIL se verifica con el servidor. Probá de nuevo cuando tengas conexión.',
  failed: 'No se pudo verificar el CUIL. Probá de nuevo en un rato.',
});

/**
 * @param {{ input: HTMLInputElement, target: HTMLInputElement, status: HTMLElement,
 *   requestPseudonym: (cuil: string) => Promise<string> }} deps
 *   `requestPseudonym` resolves to the code or rejects with an AuthError-like error
 *   ({ code: 'network' | 'expired' | 'server', status?, message }).
 * @returns {{ refresh: () => void, linked: () => boolean, pending: () => Promise<void> }}
 */
export function createCuilLink({ input, target, status, requestPseudonym }) {
  let asked = null; // the 11 digits last sent, so a repeated change does not ask twice
  let inFlight = Promise.resolve();
  const say = (text) => { status.textContent = text; };
  const linked = () => LINKED_PATTERN.test(target.value.trim());
  const idle = () => say(linked() ? CUIL_TEXT.linked : CUIL_TEXT.ask);

  async function link(digits) {
    asked = digits;
    say(CUIL_TEXT.checking);
    try {
      const code = await requestPseudonym(digits);
      if (normalizeCuit(input.value) !== digits) return; // she kept typing: that one wins
      target.value = code;
      target.dispatchEvent(new Event('input'));
      target.dispatchEvent(new Event('change'));
      input.value = '';
      input.dispatchEvent(new Event('mirror-refresh'));
      input.removeAttribute('aria-invalid');
      say(CUIL_TEXT.linked);
    } catch (err) {
      asked = null;
      input.setAttribute('aria-invalid', 'true');
      if (err?.code === 'network') say(CUIL_TEXT.offline);
      else if (err?.code === 'expired' || err?.status === 401) say(CUIL_TEXT.signIn);
      else say(err?.status && err?.message ? err.message : CUIL_TEXT.failed);
    }
  }

  function refresh() {
    const digits = normalizeCuit(input.value);
    if (!digits) {
      input.removeAttribute('aria-invalid');
      idle();
      return;
    }
    if (digits.length < 11 && /^\d*$/.test(digits)) {
      input.removeAttribute('aria-invalid');
      say(`Faltan ${11 - digits.length} dígitos.`);
      return;
    }
    try {
      validateCuit(digits, 'CUIL');
    } catch (err) {
      input.setAttribute('aria-invalid', 'true');
      say(err.message);
      return;
    }
    if (digits !== asked) inFlight = link(digits);
  }

  input.addEventListener('change', refresh);
  input.addEventListener('input', refresh);
  idle();
  return { refresh, linked, pending: () => inFlight };
}
