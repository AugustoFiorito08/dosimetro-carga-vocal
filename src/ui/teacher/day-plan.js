// Today's work plan on the phone (odd/tasks/pantallas-voz-laboral.md, S4): before measuring, the
// start, end and typed pauses of today. It starts from the saved weekly schedule and is saved back
// into it for this day of the week, so the next time it is already there.
import { PAUSE_TYPES, WEEKDAYS, scheduleFor, validateDay, weekdayOf } from '../../store/schedule.js';

export const DEFAULT_PLAN = Object.freeze({ start: '08:00', end: '16:00', breaks: Object.freeze([]) });

const latest = (schedules) => [...schedules].sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1))[0] ?? null;

/** The plan to show today: today's saved day, else the last day with work saved, else a default. */
export function planForToday(schedules, today) {
  const day = scheduleFor(schedules, today);
  if (day) return structuredClone(day);
  const last = latest(schedules);
  const any = last ? WEEKDAYS.map((d) => last.days[d]).find(Boolean) : null;
  return structuredClone(any ?? { ...DEFAULT_PLAN, breaks: [] });
}

/** The schedule to save: the latest one with today's day of the week replaced, valid from today. */
export function scheduleWithToday(schedules, today, day) {
  const last = latest(schedules);
  const days = Object.fromEntries(WEEKDAYS.map((d) => [d, last?.days[d] ?? null]));
  days[weekdayOf(today)] = validateDay(day, weekdayOf(today));
  return { validFrom: today, days };
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Form of the plan for the phone. */
export function planFormHtml(day) {
  const rows = day.breaks.map((b, i) => `<div class="t-plan-pause" data-pause="${i}">
      <label class="t-field" for="t-plan-type-${i}">Pausa ${i + 1}<select id="t-plan-type-${i}" data-plan="type">${Object.entries(PAUSE_TYPES).map(([id, label]) => `<option value="${id}"${id === (b.type ?? 'recreo') ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
      <div class="t-plan-times"><label class="t-field" for="t-plan-start-${i}">De<input id="t-plan-start-${i}" type="time" data-plan="start" value="${esc(b.start)}" /></label><label class="t-field" for="t-plan-end-${i}">A<input id="t-plan-end-${i}" type="time" data-plan="end" value="${esc(b.end)}" /></label></div>
      <button type="button" class="t-btn secondary" data-action="plan-remove" data-index="${i}">Quitar esta pausa</button>
    </div>`).join('');
  return `<div class="t-plan-times"><label class="t-field" for="t-plan-day-start">Empiezo a trabajar<input id="t-plan-day-start" type="time" data-plan="day-start" value="${esc(day.start)}" /></label>
      <label class="t-field" for="t-plan-day-end">Termino<input id="t-plan-day-end" type="time" data-plan="day-end" value="${esc(day.end)}" /></label></div>
    <h3>Pausas previstas</h3>${rows || '<p class="t-hint">Sin pausas previstas.</p>'}
    <button type="button" class="t-btn secondary" data-action="plan-add">Agregar una pausa</button>`;
}

/** The plan as the form shows it now (not validated). */
export function readPlanForm(node) {
  const v = (el, key) => el.querySelector(`[data-plan="${key}"]`).value;
  return {
    start: v(node, 'day-start'),
    end: v(node, 'day-end'),
    breaks: [...node.querySelectorAll('[data-pause]')].map((row) => ({ start: v(row, 'start'), end: v(row, 'end'), type: v(row, 'type') })),
  };
}
