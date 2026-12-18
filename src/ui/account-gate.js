// Account screens of the design (odd/tasks/cuenta-email.md, T3b, S3, S7; design/exports/*-0*.png):
// signed out, the app opens on «Ingresá»; from there «Creá tu cuenta», «Recuperá tu contraseña»
// (a 6-digit code by email) and «Elegí una contraseña nueva». The person is her account: once she
// is in, the app takes her participant code from it (src/ui/account-panel.js).
import { MIN_PASSWORD } from '../auth/supabase-auth.js';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SHORT = `La contraseña tiene que tener al menos ${MIN_PASSWORD} caracteres.`;

const ERRORS = Object.freeze({
  invalid_email: 'Escribí un correo válido.',
  invalid_credentials: 'El correo o la contraseña no coinciden.',
  email_not_confirmed: 'Todavía no confirmaste tu correo: abrí el enlace que te mandamos.',
  weak_password: SHORT,
  exists: 'Ya hay una cuenta con ese correo. Ingresá o recuperá tu contraseña.',
  invalid_code: 'El código no es correcto o venció. Revisalo o pedí otro.',
  same_password: 'Elegí una contraseña distinta de la anterior.',
  not_allowed: 'No se pudo completar con ese correo. Probá de nuevo más tarde.',
  rate_limited: 'Hubo muchos intentos seguidos. Esperá unos minutos y probá de nuevo.',
  network: 'Sin conexión. Probá de nuevo cuando haya internet.',
  server: 'Hubo un problema en el servidor. Probá de nuevo en unos minutos.',
});

/** The message for an AuthError code. */
export const gateError = (code) => ERRORS[code] ?? 'No se pudo completar. Probá de nuevo en unos minutos.';

/** First problem of the «Creá tu cuenta» form, or null. */
export function checkSignUp({ name, email, password, accepted }) {
  if (!String(name ?? '').trim()) return { field: 'name', message: 'Escribí tu nombre.' };
  if (!EMAIL.test(String(email ?? '').trim())) return { field: 'email', message: ERRORS.invalid_email };
  if (String(password ?? '').length < MIN_PASSWORD) return { field: 'password', message: SHORT };
  if (!accepted) return { field: 'accepted', message: 'Para crear la cuenta, aceptá la política de privacidad.' };
  return null;
}

/** First problem of the «Elegí una contraseña nueva» form, or null. */
export function checkNewPassword({ code, password, repeat }) {
  if (!/^\d{6}$/.test(String(code ?? '').replace(/\s/g, ''))) return { field: 'code', message: 'Escribí el código de 6 dígitos que te llegó por correo.' };
  if (String(password ?? '').length < MIN_PASSWORD) return { field: 'password', message: SHORT };
  if (password !== repeat) return { field: 'repeat', message: 'Las dos contraseñas no coinciden.' };
  return null;
}

/**
 * @param {object} deps
 * @param {ReturnType<import('../auth/supabase-auth.js').createAuthClient>} deps.auth
 * @param {HTMLElement} deps.root the #account-gate element
 * @param {() => Promise<void>} deps.onSignedIn reads the account and its role, then shows the app
 */
export function createAccountGate({ auth, root, onSignedIn, location = globalThis.location, doc = globalThis.document }) {
  const views = Object.fromEntries([...root.querySelectorAll('[data-gate-view]')].map((v) => [v.dataset.gateView, v]));
  const field = (view, name) => views[view].querySelector(`[name="${name}"]`);
  const returnTo = () => `${location.origin}${location.pathname}`;
  let recoveryEmail = '';

  function say(view, text, kind = 'error') {
    const status = views[view].querySelector('[data-gate-status]');
    status.textContent = text;
    status.dataset.kind = kind;
  }
  function clear(view) {
    say(view, '');
    for (const input of views[view].querySelectorAll('[aria-invalid]')) input.removeAttribute('aria-invalid');
    views[view].querySelector('[data-gate-resend]')?.setAttribute('hidden', '');
  }
  function fail(view, problem) {
    say(view, problem.message);
    const input = field(view, problem.field);
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      input.focus();
    }
  }
  function show(name, { focus = true } = {}) {
    for (const [key, view] of Object.entries(views)) view.hidden = key !== name;
    root.dataset.view = name;
    root.scrollTop = 0;
    doc.defaultView?.scrollTo?.(0, 0);
    if (focus) views[name].querySelector('h2')?.focus();
  }
  /** Runs a form's server call with its button busy; failures become messages. */
  async function busy(view, run) {
    const button = views[view].querySelector('button[type="submit"]');
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    try {
      await run();
    } catch (error) {
      say(view, gateError(error.code));
      if (error.code === 'email_not_confirmed') views[view].querySelector('[data-gate-resend]')?.removeAttribute('hidden');
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
  }

  for (const button of root.querySelectorAll('[data-gate-go]')) {
    button.addEventListener('click', () => {
      const from = root.dataset.view;
      const to = button.dataset.gateGo;
      clear(to);
      const email = field(from, 'email')?.value;
      if (email && field(to, 'email') && !field(to, 'email').value) field(to, 'email').value = email;
      show(to);
    });
  }
  // «Mostrar» / «Ocultar» inside each password field.
  for (const button of root.querySelectorAll('[data-show-password]')) {
    const input = button.parentElement.querySelector('input');
    button.addEventListener('click', () => {
      const shown = input.type === 'text';
      input.type = shown ? 'password' : 'text';
      button.textContent = shown ? 'Mostrar' : 'Ocultar';
      button.setAttribute('aria-pressed', String(!shown));
    });
  }
  for (const input of root.querySelectorAll('input')) {
    input.addEventListener('input', () => input.removeAttribute('aria-invalid'));
  }

  views['sign-in'].addEventListener('submit', (event) => {
    event.preventDefault();
    clear('sign-in');
    const email = field('sign-in', 'email').value;
    if (!EMAIL.test(email.trim())) return fail('sign-in', { field: 'email', message: ERRORS.invalid_email });
    if (!field('sign-in', 'password').value) return fail('sign-in', { field: 'password', message: 'Escribí tu contraseña.' });
    return busy('sign-in', async () => {
      await auth.signIn(email, field('sign-in', 'password').value);
      field('sign-in', 'password').value = '';
      await onSignedIn();
    });
  });
  views['sign-in'].querySelector('[data-gate-resend]').addEventListener('click', () => busy('sign-in', async () => {
    await auth.resendConfirmation(field('sign-in', 'email').value, returnTo());
    say('sign-in', 'Te volvimos a mandar el correo para confirmar tu cuenta.', 'ok');
  }));

  views['sign-up'].addEventListener('submit', (event) => {
    event.preventDefault();
    clear('sign-up');
    const form = {
      name: field('sign-up', 'name').value,
      email: field('sign-up', 'email').value,
      password: field('sign-up', 'password').value,
      accepted: field('sign-up', 'accepted').checked,
    };
    const problem = checkSignUp(form);
    if (problem) return fail('sign-up', problem);
    return busy('sign-up', async () => {
      const result = await auth.signUp(form.email, form.password, returnTo(), { name: form.name });
      field('sign-up', 'password').value = '';
      if (result.session) {
        await onSignedIn();
        return;
      }
      field('sign-in', 'email').value = form.email.trim();
      clear('sign-in');
      show('sign-in');
      say('sign-in', `Te mandamos un correo a ${form.email.trim()}. Abrí el enlace para confirmar tu cuenta y listo.`, 'ok');
    });
  });

  views.recover.addEventListener('submit', (event) => {
    event.preventDefault();
    clear('recover');
    const email = field('recover', 'email').value;
    if (!EMAIL.test(email.trim())) return fail('recover', { field: 'email', message: ERRORS.invalid_email });
    return busy('recover', async () => {
      await auth.requestRecovery(email);
      recoveryEmail = email.trim();
      clear('new-password');
      show('new-password');
      say('new-password', `Te mandamos el código a ${recoveryEmail}.`, 'ok');
    });
  });

  views['new-password'].querySelector('[data-gate-resend-code]').addEventListener('click', () => busy('new-password', async () => {
    await auth.requestRecovery(recoveryEmail);
    say('new-password', `Te mandamos otro código a ${recoveryEmail}.`, 'ok');
  }));
  views['new-password'].addEventListener('submit', (event) => {
    event.preventDefault();
    clear('new-password');
    const form = { code: field('new-password', 'code').value, password: field('new-password', 'password').value, repeat: field('new-password', 'repeat').value };
    const problem = checkNewPassword(form);
    if (problem) return fail('new-password', problem);
    return busy('new-password', async () => {
      await auth.verifyRecovery(recoveryEmail, form.code);
      await auth.updatePassword(form.password);
      await auth.signOut(); // the design: «Después vas a ingresar con la contraseña nueva.»
      for (const name of ['code', 'password', 'repeat']) field('new-password', name).value = '';
      field('sign-in', 'email').value = recoveryEmail;
      clear('sign-in');
      show('sign-in');
      say('sign-in', 'Listo: tu contraseña cambió. Ingresá con la nueva.', 'ok');
      field('sign-in', 'password').focus();
    });
  });

  return {
    /** Shows «Ingresá» over the app (signed out). */
    open() {
      if (!root.hidden) return;
      root.hidden = false;
      doc.body.dataset.gate = 'open';
      show('sign-in', { focus: false });
    },
    /** Hides the account screens (signed in). */
    close() {
      root.hidden = true;
      delete doc.body.dataset.gate;
    },
  };
}
