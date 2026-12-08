// Weekly schedule editor (odd/tasks/horario-semanal.md, T3, S1, S3): the teacher loads her week
// once — start, end and breaks, the same every day or per day — valid from a date. Shown in the
// technical view and, adopted, in the teacher view (Mi jornada). Saved on the phone and, signed in
// as that teacher, in the database (src/store/schedule-store.js).
import { PAUSE_TYPES, WEEKDAYS, WORKWEEK, sameEveryDay } from '../store/schedule.js';

const DAY_NAMES = Object.freeze({ mon: 'Lunes', tue: 'Martes', wed: 'Miércoles', thu: 'Jueves', fri: 'Viernes', sat: 'Sábado', sun: 'Domingo' });
const WEEKEND = Object.freeze(['sat', 'sun']);
const DEFAULT_DAY = Object.freeze({ start: '08:00', end: '12:00', breaks: [] });
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const dateLabel = (iso) => iso.split('-').reverse().join('/');
const sameDays = (days) => WORKWEEK.every((d) => JSON.stringify(days[d]) === JSON.stringify(days.mon));
const typeOptions = (type) => Object.entries(PAUSE_TYPES).map(([id, label]) => `<option value="${id}"${id === (type ?? 'recreo') ? ' selected' : ''}>${label}</option>`).join('');

/**
 * @param {object} deps
 * @param {HTMLElement} deps.root the panel (a <details> with a [data-schedule-body])
 * @param {ReturnType<import('../store/schedule-store.js').createScheduleStore>} deps.store
 * @param {() => string} deps.getParticipant the teacher code of the workday form
 * @param {() => void} [deps.onSaved]
 */
export function createSchedulePanel({ root, store, getParticipant, onSaved }) {
  const body = root.querySelector('[data-schedule-body]');
  let draft = null; // { validFrom, same, days }
  let saved = [];
  let status = '';

  function dayBlock(key, label, day) {
    const on = day !== null;
    const d = day ?? DEFAULT_DAY;
    return `<fieldset class="schedule-day" data-day="${key}">
      <legend>${label}</legend>
      <label class="sync-toggle"><input type="checkbox" data-field="on"${on ? ' checked' : ''}> Hay trabajo</label>
      <div class="schedule-times"${on ? '' : ' hidden'}>
        <label>Inicio <input type="time" data-field="start" value="${esc(d.start)}" required></label>
        <label>Fin <input type="time" data-field="end" value="${esc(d.end)}" required></label>
        <div class="schedule-breaks">${d.breaks.map((b, i) => `<div class="schedule-break" data-break="${i}">
          <label>Pausa ${i + 1} <select data-field="break-type">${typeOptions(b.type)}</select></label>
          <label>de <input type="time" data-field="break-start" value="${esc(b.start)}" required></label>
          <label>a <input type="time" data-field="break-end" value="${esc(b.end)}" required></label>
          <button type="button" class="btn" data-action="break-remove" aria-label="Quitar la pausa ${i + 1}">Quitar</button></div>`).join('')}</div>
        <button type="button" class="btn" data-action="break-add">Agregar pausa</button>
      </div></fieldset>`;
  }

  function render() {
    const code = getParticipant();
    if (!code) {
      body.innerHTML = '<p class="hint">Completá tu código de participante para cargar tu horario.</p>';
      return;
    }
    const d = draft;
    const days = d.same
      ? [dayBlock('all', 'Lunes a viernes', d.days.mon), ...WEEKEND.map((k) => dayBlock(k, DAY_NAMES[k], d.days[k] ?? null))].join('')
      : WEEKDAYS.map((k) => dayBlock(k, DAY_NAMES[k], d.days[k] ?? null)).join('');
    body.innerHTML = `
      <p class="hint">Tu horario de trabajo: inicio, fin y cada pausa (recreo, almuerzo, aseo…). Se dibuja arriba de la partitura para comparar la jornada con tu voz.</p>
      <label>Vigente desde <input type="date" data-field="validFrom" value="${esc(d.validFrom)}" required></label>
      <label class="sync-toggle"><input type="checkbox" data-field="same"${d.same ? ' checked' : ''}> Lunes a viernes iguales</label>
      ${days}
      <div class="sync-actions"><button type="button" class="btn primary" data-action="schedule-save">Guardar horario</button></div>
      <p class="message" role="status" aria-live="polite">${esc(status)}</p>
      ${saved.length ? `<p class="hint">Horarios guardados: ${saved.map((s) => `<button type="button" class="btn" data-action="schedule-load" data-valid-from="${esc(s.validFrom)}">vigente desde ${dateLabel(s.validFrom)}</button>`).join(' ')}</p>` : ''}`;
  }

  /** The draft as the form shows it now. */
  function readForm() {
    const read = (block) => {
      if (!block.querySelector('[data-field="on"]').checked) return null;
      return {
        start: block.querySelector('[data-field="start"]').value,
        end: block.querySelector('[data-field="end"]').value,
        breaks: [...block.querySelectorAll('[data-break]')].map((row) => ({
          start: row.querySelector('[data-field="break-start"]').value,
          end: row.querySelector('[data-field="break-end"]').value,
          type: row.querySelector('[data-field="break-type"]').value,
        })),
      };
    };
    const same = body.querySelector('[data-field="same"]').checked;
    const readDay = (k) => read(body.querySelector(`[data-day="${k}"]`));
    const days = draft.same
      ? { ...sameEveryDay(read(body.querySelector('[data-day="all"]'))), ...Object.fromEntries(WEEKEND.map((k) => [k, readDay(k)])) }
      : Object.fromEntries(WEEKDAYS.map((k) => [k, readDay(k)]));
    return { validFrom: body.querySelector('[data-field="validFrom"]').value, same, days };
  }

  async function load() {
    const code = getParticipant();
    if (!code) return render();
    saved = await store.list(code);
    const latest = saved[0];
    draft = latest
      ? { validFrom: latest.validFrom, same: sameDays(latest.days), days: structuredClone(latest.days) }
      : { validFrom: today(), same: true, days: sameEveryDay(structuredClone(DEFAULT_DAY)) };
    render();
  }

  body.addEventListener('change', (event) => {
    const field = event.target.dataset?.field;
    if (field !== 'same' && field !== 'on') return;
    const next = readForm();
    // Switching to per day starts every day from the shared one; back to the same, from Monday.
    draft = field === 'same'
      ? { ...next, days: next.same ? { ...sameEveryDay(next.days.mon), sat: next.days.sat ?? null, sun: next.days.sun ?? null } : next.days }
      : { ...next, same: draft.same };
    render();
  });

  body.addEventListener('click', async (event) => {
    const action = event.target.dataset?.action;
    if (!action) return;
    if (action === 'schedule-load') {
      const s = saved.find((x) => x.validFrom === event.target.dataset.validFrom);
      draft = { validFrom: s.validFrom, same: sameDays(s.days), days: structuredClone(s.days) };
      status = '';
      return render();
    }
    if (action === 'break-add' || action === 'break-remove') {
      const block = event.target.closest('[data-day]');
      draft = { ...readForm(), same: draft.same };
      const keys = block.dataset.day === 'all' ? WORKWEEK : [block.dataset.day];
      for (const k of keys) {
        const day = draft.days[k];
        if (!day) continue;
        if (action === 'break-add') {
          const last = day.breaks.at(-1)?.end ?? day.start;
          day.breaks.push({ start: last, end: last, type: 'recreo' });
        } else {
          day.breaks.splice(Number(event.target.closest('[data-break]').dataset.break), 1);
        }
      }
      return render();
    }
    if (action === 'schedule-save') {
      draft = { ...readForm(), same: draft.same };
      try {
        const r = await store.save(getParticipant(), { validFrom: draft.validFrom, days: draft.days });
        status = { saved: 'Horario guardado en este celular y en la base del estudio.', pending: 'Horario guardado en este celular; se envía a la base cuando haya conexión y consentimiento.', local: 'Horario guardado en este celular.' }[r.remote];
        saved = await store.list(getParticipant());
        onSaved?.();
      } catch (error) {
        status = error instanceof RangeError ? `Revisá el horario: ${scheduleError(error.message)}` : `No se pudo guardar: ${error.message}`;
      }
      return render();
    }
  });

  return { refresh: load };
}

/** The validation message in plain Spanish. */
function scheduleError(message) {
  if (message.includes('end after it starts')) return 'cada jornada y cada pausa tienen que terminar después de empezar.';
  if (message.includes('inside the workday')) return 'las pausas tienen que estar dentro del horario de trabajo, en orden y sin superponerse.';
  if (message.includes('HH:MM')) return 'completá todas las horas.';
  if (message.includes('validFrom')) return 'completá la fecha «vigente desde».';
  if (message.includes('at most')) return 'hay como máximo 12 pausas por día.';
  return message;
}
