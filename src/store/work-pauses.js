// Pauses marked live (odd/tasks/pantallas-voz-laboral.md, S4-S5): «Estoy en pausa» adds an event
// { type: 'pausa', note: <pause type> } and «Vuelvo al trabajo» one { type: 'fin_pausa' }. They only
// describe the workday: the measurement goes on and the occupational dose counts every voice.

/** The pause still open (a start without an end after it), or null. */
export function openPause(events) {
  let open = null;
  for (const e of [...events].sort((a, b) => a.t - b.t)) {
    if (e.type === 'pausa') open = { t: e.t, type: e.note ?? 'otra' };
    else if (e.type === 'fin_pausa') open = null;
  }
  return open;
}

/** Each marked pause as { type, from, to } in seconds; one still open ends at `endS`. */
export function pauseIntervals(events, endS) {
  const out = [];
  let open = null;
  for (const e of [...events].sort((a, b) => a.t - b.t)) {
    if (e.type === 'pausa') {
      if (open) out.push({ ...open, to: e.t });
      open = { type: e.note ?? 'otra', from: e.t };
    } else if (e.type === 'fin_pausa' && open) {
      out.push({ ...open, to: e.t });
      open = null;
    }
  }
  if (open) out.push({ ...open, to: Math.max(open.from, endS) });
  return out;
}
