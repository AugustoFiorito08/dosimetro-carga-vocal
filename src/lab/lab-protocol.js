// Laboratory reading study (odd/tasks/modo-laboratorio.md, S2). Every condition reads 30 min in a
// 60 min session, so the dose D0 is about the same; only how the pauses are spread changes, which
// is what the memory of the dose models responds to:
//   A: 30 min read, 30 min rest · B: 10/10 min ×3 · C: 2/2 min ×15 · D: 30 s/30 s ×60.

export const LAB_SESSION_S = 3600;

export const LAB_CONDITIONS = Object.freeze({
  A: Object.freeze({ readS: 1800, restS: 1800, blocks: 1, short: '30/30 min', label: 'A · 30 min seguidos y 30 min de descanso' }),
  B: Object.freeze({ readS: 600, restS: 600, blocks: 3, short: '10/10 min ×3', label: 'B · 10 min de lectura y 10 de descanso, 3 veces' }),
  C: Object.freeze({ readS: 120, restS: 120, blocks: 15, short: '2/2 min ×15', label: 'C · 2 min de lectura y 2 de descanso, 15 veces' }),
  D: Object.freeze({ readS: 30, restS: 30, blocks: 60, short: '30/30 s ×60', label: 'D · 30 s de lectura y 30 s de descanso, 60 veces' }),
  // E tests the whole laboratory mode: 30 s of reading once, follow-ups in seconds. Never part of the analysis.
  E: Object.freeze({ readS: 30, restS: 0, blocks: 1, sessionS: 30, test: true, short: 'prueba 30 s', label: 'E · Prueba de funcionamiento: 30 s de lectura (no se analiza)' }),
});

/** The conditions of the study, compared in the analysis: every one but the test. */
export const STUDY_CONDITION_IDS = Object.freeze(Object.keys(LAB_CONDITIONS).filter((id) => !LAB_CONDITIONS[id].test));

/** Whether a condition is the functional test (E), kept out of the analysis. */
export const isTestCondition = (id) => LAB_CONDITIONS[id]?.test === true;

function conditionOf(id) {
  const c = LAB_CONDITIONS[id];
  if (!c) throw new RangeError(`unknown laboratory condition ${id}`);
  return c;
}

/** The read and rest periods of a condition, in seconds from the start of the session. */
export function labSchedule(id) {
  const c = conditionOf(id);
  const out = [];
  for (let b = 0; b < c.blocks; b++) {
    const from = b * (c.readS + c.restS);
    out.push({ phase: 'read', block: b + 1, fromS: from, toS: from + c.readS });
    if (c.restS > 0) out.push({ phase: 'rest', block: b + 1, fromS: from + c.readS, toS: from + c.readS + c.restS });
  }
  return out;
}

/**
 * What the timer shows `elapsedS` seconds after the session started: 'read' or 'rest' with the
 * block number and the seconds left in it, 'waiting' before the start and 'done' at 60 min.
 */
export function labPhase(id, elapsedS) {
  const c = conditionOf(id);
  const sessionS = c.sessionS ?? LAB_SESSION_S;
  if (elapsedS < 0) return { phase: 'waiting', block: 0, blocks: c.blocks, remainingS: 0, totalRemainingS: sessionS };
  if (elapsedS >= sessionS) return { phase: 'done', block: c.blocks, blocks: c.blocks, remainingS: 0, totalRemainingS: 0 };
  const cycle = c.readS + c.restS;
  const block = Math.floor(elapsedS / cycle);
  const within = elapsedS - block * cycle;
  const reading = within < c.readS;
  return {
    phase: reading ? 'read' : 'rest',
    block: block + 1,
    blocks: c.blocks,
    remainingS: reading ? c.readS - within : cycle - within,
    totalRemainingS: sessionS - elapsedS,
  };
}

const mmss = (s) => {
  const total = Math.max(0, Math.ceil(s));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

/** Text of the block timer of the live panel: the instruction and its detail. */
export function labTimerText(id, elapsedS) {
  const p = labPhase(id, elapsedS);
  if (isTestCondition(id) && p.phase === 'waiting') return { phase: p.phase, instruction: 'Tocá «Iniciar» para empezar la prueba', detail: 'Prueba: 30 s de lectura, una sola vez; vas a escuchar un sonido al terminar.' };
  if (isTestCondition(id) && p.phase === 'done') return { phase: p.phase, instruction: 'Prueba terminada: tocá «Finalizar sesión»', detail: 'Después, la app te pregunta la fatiga a los +5, +15 y +30 s y la mañana simulada a los +60 s.' };
  if (p.phase === 'waiting') return { phase: p.phase, instruction: 'Tocá «Iniciar» para empezar la sesión de laboratorio', detail: 'Sesión de 60 min con 30 min de lectura; vas a escuchar un sonido en cada cambio.' };
  if (p.phase === 'done') return { phase: p.phase, instruction: 'Sesión de laboratorio terminada: tocá «Finalizar sesión»', detail: 'Después, en «Mi jornada», la fatiga a los +5, +15 y +30 min.' };
  return {
    phase: p.phase,
    instruction: p.phase === 'read' ? 'Leé' : 'Descansá',
    detail: `Bloque ${p.block} de ${p.blocks} · quedan ${mmss(p.remainingS)} · sesión: ${mmss(p.totalRemainingS)}`,
  };
}
