// Exact recomputation from the primary frames of a workday (vd-des-frames/1, src/store/frame-record.js;
// odd/tasks/tramas-primarias.md, S5): the engine replayed frame by frame with the same rules
// (src/math/load-state.js, src/math/dose-models.js), so with the recording parameters it gives
// the stored doses, and with others it gives what the engine would have given. Besides the dose
// parameters, the pressure reference and the intensity exponent can change:
//   P_k = rms_k · scale     scale = calibration coefficient, or 1/A_0 for the own-voice reference
//   I_k = (P_k / P_0)^q     q = 2 in the engine
// Paused intervals have no frames, so H does not evolve there, as in the engine.
import { DOSE_MODELS, doseIncrements, resolveModelParams } from '../math/dose-models.js';
import { updateLoadState } from '../math/load-state.js';
import { CATEGORIES } from '../dsp/frame-classifier.js';
import { splFromPressure } from '../dsp/acoustic-calibration.js';
import { validateFramesHeader } from '../store/frame-record.js';
import { createScoreSeries } from '../ui/score-series.js';
import { createSecondSeries } from '../store/second-series.js';

const positive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0;

/** Digital-to-pressure scale of a record, with an optional other A_0 for an own-voice record. */
function pressureScale(header, a0Rms) {
  const p = header.pressureScale;
  if (a0Rms !== undefined) {
    if (p.mode !== 'own_voice') throw new RangeError('another A_0 only applies to a record normalized to the own voice');
    if (!positive(a0Rms)) throw new RangeError(`A_0 must be positive, got ${a0Rms}`);
    return 1 / a0Rms;
  }
  if (p.mode === 'calibrated') return p.coefficient;
  if (p.mode === 'own_voice') return 1 / p.a0Rms;
  return 1;
}

/**
 * @param {object} header vd-des-frames/1 header
 * @param {ReturnType<import('../store/frame-record.js').decodeFrames>} frames
 * @param {{ params?: object, q?: number, a0Rms?: number }} options params as in resolveModelParams
 * @returns {{ doses: Record<string, number>, hFinal: number, hMax: number, phonationS: number, q: number, params: object }}
 */
export function recomputeFromFrames(header, frames, options = {}) {
  return recomputeWith(header, frames, options, null);
}

/** The engine replay; onFrame(i, h, doses, intensity) sees each frame after its update, doses cumulative. */
function recomputeWith(header, frames, { params = {}, q = 2, a0Rms } = {}, onFrame) {
  validateFramesHeader(header);
  if (!positive(q)) throw new RangeError(`q must be positive, got ${q}`);
  const resolved = resolveModelParams(params);
  const scale = pressureScale(header, a0Rms);
  const p0 = header.referencePressure;
  const dt = header.dt;
  const doses = Object.fromEntries(DOSE_MODELS.map((m) => [m, 0]));
  let h = 0;
  let hMax = 0;
  let phonationS = 0;
  for (let i = 0; i < frames.phi.length; i++) {
    const phi = frames.phi[i];
    h = updateLoadState(h, phi, dt, resolved.beta);
    if (h > hMax) hMax = h;
    let intensity = 0;
    if (phi === 1) {
      phonationS += dt;
      const rms = 10 ** (frames.levelDb[i] / 20);
      intensity = ((rms * scale) / p0) ** q;
      const increments = doseIncrements({ f0: frames.f0[i] ?? 0, intensity, phi, h, dt }, resolved);
      for (const m of DOSE_MODELS) doses[m] += increments[m];
    }
    onFrame?.(i, h, doses, intensity);
  }
  return { doses, hFinal: h, hMax, phonationS, q, params: resolved };
}

/**
 * A past workday replayed frame by frame (odd/tasks/base-por-roles.md, T4), with the recording's
 * pressure reference and the engine's q = 2: the totals of recomputeFromFrames plus what the boards
 * show — the score series (cumulative doses and H per frame, F0 and level of the voiced frames),
 * the voiced F0 and level values, the measured time, the valid share and the conventional doses.
 * The level is in dB SPL for a calibrated record, in dBFS otherwise, as in the live score.
 * @returns {{ series, doses: Record<string, number>, hFinal: number, hMax: number, phonationS: number,
 *   durationS: number, validRatio: number, f0Values: number[], levelValues: number[], perSecond: object }}
 */
export function replayFrames(header, frames, { params = {}, series = createScoreSeries() } = {}) {
  const calibrated = header.pressureScale.mode === 'calibrated';
  const levelOf = (i) => (calibrated ? splFromPressure(10 ** (frames.levelDb[i] / 20) * header.pressureScale.coefficient) : frames.levelDb[i]);
  const f0Values = [];
  const levelValues = [];
  let time = 0;
  let cycle = 0;
  let uncertain = 0;
  series.reset();
  const seconds = createSecondSeries();
  const totals = recomputeWith(header, frames, { params }, (i, h, doses, intensity) => {
    seconds.push({ dt: header.dt, phi: frames.phi[i], f0: frames.f0[i], intensity });
    const phi = frames.phi[i];
    if (frames.category[i] === CATEGORIES.UNCERTAIN && phi !== 1) uncertain += 1;
    let f0 = null;
    let level = null;
    if (phi === 1) {
      f0 = frames.f0[i];
      level = levelOf(i);
      time += header.dt;
      if (Number.isFinite(f0)) {
        cycle += f0 * header.dt;
        f0Values.push(f0);
      }
      if (Number.isFinite(level)) levelValues.push(level);
    }
    series.push({ t: frames.timestamps[i], dt: header.dt, phi, f0, level, h, doses });
  });
  const n = frames.phi.length;
  return {
    ...totals,
    series,
    doses: { ...totals.doses, time, cycle },
    durationS: n * header.dt,
    validRatio: n ? 1 - uncertain / n : 0,
    f0Values,
    levelValues,
    // As the live session keeps it, for the recomputation in Analítica (src/stats/dose-recompute.js).
    perSecond: seconds.toJSON(),
  };
}
