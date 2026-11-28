// Exact recomputation from the frames for Analítica (odd/tasks/base-por-roles.md, T6, S7): each
// workday replayed frame by frame (recomputeFromFrames) with the chosen dose parameters, the
// intensity exponent q and the own-voice reference A_0 scaled by a factor. A calibrated or relative
// record keeps its own scale: only an own-voice A_0 can be moved. Slower than the 1 Hz
// recomputation, so it runs on request, not while a slider moves.
import { recomputeFromFrames } from './frame-recompute.js';

export const Q_RANGE = Object.freeze({ min: 1, max: 4, step: 0.1, initial: 2 });
export const A0_FACTOR_RANGE = Object.freeze({ min: 0.5, max: 2, step: 0.05, initial: 1 });

const inside = (v, r) => typeof v === 'number' && v >= r.min - 1e-12 && v <= r.max + 1e-12;

/**
 * @param {{ workday: object, header: object, frames: object }[]} items
 * @param {{ params: object, q: number, a0Factor: number }} options params as from recomputeParams
 * @returns {{ workday: object, doses: Record<string, number> }[]}
 */
export function exactRecompute(items, { params, q, a0Factor }) {
  if (!inside(q, Q_RANGE)) throw new RangeError(`q must be in ${Q_RANGE.min}-${Q_RANGE.max}, got ${q}`);
  if (!inside(a0Factor, A0_FACTOR_RANGE)) throw new RangeError(`the A_0 factor must be in ${A0_FACTOR_RANGE.min}-${A0_FACTOR_RANGE.max}, got ${a0Factor}`);
  return items.map(({ workday, header, frames }) => {
    const own = header.pressureScale.mode === 'own_voice';
    const r = recomputeFromFrames(header, frames, { params, q, ...(own ? { a0Rms: header.pressureScale.a0Rms * a0Factor } : {}) });
    return { workday, doses: r.doses };
  });
}
