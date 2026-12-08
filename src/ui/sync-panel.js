// Upload panel (spec §14.1; odd/tasks/base-por-roles.md, T3). The upload belongs to the signed-in
// teacher: her account says who she is and the database checks her code, school and consent. The
// consent text of CONSENT_VERSION is shown here, and its box is the switch: ticking it records
// the acceptance in the database and starts the upload, unticking it withdraws it and stops it.
// While active, the sync service sends the queued workdays as vd-des-upload/2 and their frames.
import { acceptConsent, activeConsent, loadConsents, withdrawConsent } from '../store/consent-store.js';
import { createSyncService } from '../store/sync-service.js';
import { toUploadPayload } from '../store/upload-contract.js';
import { createUserTransport } from '../store/user-transport.js';
import { CONSENT_VERSION } from '../store/sync-settings.js';

/**
 * The last consent confirmed online on this device. A phone opened without connection cannot ask
 * the database, so while this says she accepted, her saves keep going to the queue and are sent
 * when the connection and the session come back. Forgotten when the database says there is no
 * consent, on withdrawal, on sign-out and for a non-teacher account.
 */
const REMEMBERED_KEY = 'dosimetro.upload-consent';

const ERROR_HINTS = {
  signin: 'la sesión venció: entrá de nuevo con tu cuenta',
  forbidden: 'la base no aceptó la jornada (¿es de tu código y tu lugar de trabajo, y el consentimiento está vigente?)',
  invalid: 'la base rechazó los datos de la jornada',
};

const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * @param {object} deps
 * @param {(id: string) => HTMLElement} deps.$
 * @param {{ list, get, removeIfRev, updateIfRev }} deps.outbox
 * @param {{ removeIf }} deps.repository the plain local repository
 * @param {{ rest: Function }} deps.auth the signed-in session (src/auth/supabase-auth.js)
 * @param {{ get, remove } | null} [deps.frames]
 * @param {() => void} [deps.onPurged]
 * @param {Window} [deps.win]
 * @param {Storage} [deps.storage]
 * @param {{ setInterval, clearInterval }} [deps.timers]
 */
export function createSyncPanel({ $, outbox, repository, auth, frames = null, onPurged, win = globalThis.window, storage = globalThis.localStorage, timers = globalThis }) {
  let access = null;
  let consent = null;
  let service = null;
  let lastEvent = null;
  let busy = false;
  let consentError = '';

  const teacher = () => access?.teacher ?? null;
  const isEnabled = () => service !== null;

  function remembered() {
    try {
      const r = JSON.parse(storage?.getItem(REMEMBERED_KEY) ?? 'null');
      return r?.version === CONSENT_VERSION && typeof r.participantId === 'string' ? r : null;
    } catch {
      return null;
    }
  }
  function remember(participantId) {
    try { storage?.setItem(REMEMBERED_KEY, JSON.stringify({ participantId, version: CONSENT_VERSION })); } catch { /* storage blocked */ }
  }
  function forget() {
    try { storage?.removeItem(REMEMBERED_KEY); } catch { /* storage blocked */ }
  }
  /** Saves go to the queue while uploading, or while offline with a consent confirmed before. */
  const isQueueing = () => service !== null || remembered() !== null;

  function setStatus(text, tone = 'info') {
    $('sync-status').textContent = text;
    $('sync-status').dataset.tone = tone;
  }

  function describeError(error) {
    const hint = ERROR_HINTS[error?.code];
    return hint ? `${hint} — ${error.message}` : String(error?.message ?? error);
  }

  function describeEvent(event) {
    if (!event) return '';
    if (event.type === 'sent' && event.kind === 'frames') return ` Últimos datos por trama enviados a las ${clock(event.at)}.`;
    if (event.type === 'sent') return ` Última jornada enviada a las ${clock(event.at)}.`;
    if (event.type === 'retry') return ` Falló el intento ${event.attempts}; se reintenta a las ${clock(event.nextAttemptAt)}: ${describeError(event.error)}.`;
    if (event.type === 'rejected' && String(event.key).startsWith('frames:')) return ` Los datos por trama de una jornada no se enviarán: ${describeError(event.error)}.`;
    if (event.type === 'rejected') return ` La base rechazó una jornada y no se reintentará: ${describeError(event.error)}.`;
    return '';
  }

  function renderAccount() {
    const t = teacher();
    $('sync-account').textContent = !access
      ? 'Para enviar tus jornadas al estudio, entrá con tu cuenta (botón «Entrar» arriba).'
      : t
        ? `Participante ${t.participantId} · lugar de trabajo ${t.schoolId}.`
        : 'Tu cuenta no es de participante: desde este equipo no se envían jornadas.';
    $('sync-consent').hidden = !t;
    $('sync-enabled').checked = Boolean(consent);
    $('sync-enabled').disabled = busy || !t;
    $('sync-consent-status').textContent = consent
      ? `Consentimiento aceptado el ${new Date(consent.accepted_at).toLocaleDateString('es-AR')} (${consent.version}). Para retirarlo, destilde la casilla: el envío se detiene.`
      : 'Si no lo acepta, sus datos quedan solo en este celular. Puede retirarlo cuando quiera destildando la casilla.';
  }

  async function renderStatus() {
    $('sync-badge').textContent = isEnabled() ? 'Activado' : 'Desactivado';
    $('sync-flush').disabled = !isEnabled();
    let counts;
    try {
      const items = await outbox.list();
      const workdays = items.filter((i) => i.kind !== 'frames');
      counts = {
        pending: workdays.filter((i) => i.state === 'pending').length,
        rejected: workdays.filter((i) => i.state === 'rejected').length,
        frames: items.filter((i) => i.kind === 'frames').length,
        framesRejected: items.filter((i) => i.kind === 'frames' && i.state === 'rejected').length,
      };
    } catch (error) {
      return setStatus(`No se pudo leer la cola de envío: ${error.message}`, 'error');
    }
    const queue = `En cola: ${plural(counts.pending, 'jornada pendiente', 'jornadas pendientes')}${counts.rejected ? `, ${plural(counts.rejected, 'rechazada', 'rechazadas')}` : ''}${counts.frames ? `; datos por trama de ${plural(counts.frames, 'jornada', 'jornadas')}${counts.framesRejected ? ` (${plural(counts.framesRejected, 'rechazada', 'rechazadas')})` : ''}` : ''}.`;
    if (!isEnabled()) {
      if (consentError) return setStatus(`${consentError} ${queue}`, 'error');
      return setStatus(`Envío desactivado: no sale nada de este celular. ${queue}`);
    }
    const tone = lastEvent && lastEvent.type !== 'sent' ? 'error' : 'info';
    return setStatus(`Envío activado. ${queue}${describeEvent(lastEvent)}`, tone);
  }

  function stopService() {
    service?.stop();
    service = null;
  }

  /** Runs the upload only for a signed-in teacher with an active consent. */
  function apply() {
    stopService();
    if (!teacher() || !consent) return;
    service = createSyncService({
      transport: createUserTransport({ auth }),
      outbox,
      repository,
      frames,
      buildPayload: toUploadPayload,
      timers,
      // The workday stays on the phone after it is sent: Mi jornada and the recovery still read it
      // here until they read the database (T4).
      purgeAfterSync: false,
      onEvent: (event) => {
        lastEvent = { ...event, at: Date.now() };
        if (event.type === 'sent' && event.purged) onPurged?.();
        renderStatus();
      },
      onError: (error) => setStatus(`Error en la cola de envío: ${error.message}`, 'error'),
    });
    service.start();
    service.flush();
  }

  async function readConsent() {
    consent = null;
    consentError = '';
    const t = teacher();
    if (t) {
      try {
        consent = activeConsent(await loadConsents(auth));
        if (consent) remember(t.participantId);
        else forget();
      } catch (error) {
        consentError = error.code === 'network'
          ? `Sin conexión: no se pudo leer tu consentimiento.${remembered() ? ' Lo que guardes queda en la cola y se envía al volver la conexión.' : ''}`
          : `No se pudo leer tu consentimiento: ${error.message}.`;
      }
    } else if (access) {
      forget(); // signed in with an account that is not a teacher
    } else if (remembered()) {
      consentError = 'Sin conexión o sin sesión: lo que guardes queda en la cola y se envía cuando vuelvas a entrar con conexión.';
    }
    renderAccount();
    apply();
    await renderStatus();
  }

  $('sync-enabled').addEventListener('change', async (event) => {
    const t = teacher();
    if (!t) return;
    const accept = event.target.checked;
    if (!accept && !win?.confirm('¿Retirar el consentimiento? El envío se detiene y no sale nada más de este celular. Lo ya enviado queda en la base hasta que pida borrarlo.')) {
      event.target.checked = true;
      return;
    }
    busy = true;
    renderAccount();
    try {
      if (accept) {
        await acceptConsent(auth, t.participantId);
        await requeueRejected();
      } else {
        await withdrawConsent(auth, t.participantId);
        forget();
      }
      lastEvent = null;
    } catch (error) {
      setStatus(`No se pudo ${accept ? 'registrar' : 'retirar'} el consentimiento: ${error.code === 'network' ? 'sin conexión' : error.message}.`, 'error');
    } finally {
      busy = false;
    }
    await readConsent();
  });

  /** After accepting again, what the database rejected without a consent goes back to the queue. */
  async function requeueRejected() {
    for (const item of await outbox.list()) {
      if (item.state !== 'rejected') continue;
      await outbox.updateIfRev(item.key, item.rev, (current) => ({ ...current, state: 'pending', attempts: 0, nextAttemptAt: 0, lastError: null }));
    }
  }

  $('sync-flush').addEventListener('click', async () => {
    if (!service) return;
    setStatus('Enviando…');
    const result = await service.flush();
    await renderStatus();
    if (result.skipped === 'offline') setStatus(`Sin conexión: se enviará al volver. ${$('sync-status').textContent}`, 'error');
    else if (result.sent === 0 && result.failed === 0) setStatus(`No había jornadas para enviar ahora. ${$('sync-status').textContent}`);
  });

  win?.addEventListener('online', () => { service?.flush(); });

  renderAccount();
  renderStatus();

  return {
    isEnabled,
    isQueueing,
    /** Explicit sign-out: stop and forget the remembered consent of this device. */
    signedOut() {
      forget();
      access = null;
      return readConsent();
    },
    /** Sends what is due now (after a save); no-op while disabled. */
    flush() {
      service?.flush();
    },
    /** The signed-in roles changed (src/ui/account-panel.js): re-read the consent. */
    setAccess(next) {
      access = next;
      return readConsent();
    },
  };
}
