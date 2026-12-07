// Outcomes of the dose-response analysis (Analítica): the functional case CASE_FUNC_v0.1
// (protocol decision 5) and the end-of-workday fatigue change ΔF (primary, protocol decision 4), and as secondary outcomes the recovery indices AUC_F (0-4 h,
// comparable) and T90 (src/stats/recovery.js), the effort change ΔE (Borg CR10) and the acoustic
// change ΔCPPS of the sustained /a/. Each one has a value per workday (NaN when unknown) and a
// case rule (1, 0 or null) for the ROC; every threshold is provisional.
import { recoveryIndices } from './recovery.js';

/**
 * Functional case rule (protocol decision 5), versioned and provisional until frozen with the
 * model: relevant fatigue at the end of the workday that is not recovered the next morning.
 * It uses only the fatigue VAS, never the dose.
 */
export const CASE_FUNC = Object.freeze({
  id: 'CASE_FUNC_v0.1',
  status: 'provisional',
  residualShare: 0.5,
  rule: 'Caso: EVA post − pre ≥ umbral y, a la mañana siguiente, EVA − pre ≥ la mitad de ese aumento. Control: aumento menor al umbral. Sin dato: falta el pre o el post, o falta la mañana siguiente cuando el aumento alcanzó el umbral.',
});

export const OUTCOMES = Object.freeze({
  caseFunc: Object.freeze({
    label: `Caso funcional · fatiga que sigue a la mañana siguiente (${CASE_FUNC.id})`, short: 'EVA mañana − pre', unit: 'pts', role: 'primary',
    thresholdKey: 'funcThreshold', defaultThreshold: 20, min: 1, max: 100,
    caseText: (t) => `ΔEVA ≥ ${t} y a la mañana queda ≥ la mitad`, thresholdText: 'Caso: aumento de EVA ≥', thresholdUnit: 'puntos, sin recuperar a la mañana',
  }),
  deltaF: Object.freeze({
    label: 'ΔF · cambio de fatiga (EVA post − pre)', short: 'ΔEVA', unit: 'pts', role: 'primary',
    thresholdKey: 'caseThreshold', defaultThreshold: 20, min: 1, max: 100,
    caseText: (t) => `ΔEVA ≥ ${t}`, thresholdText: 'Caso: aumento de EVA ≥', thresholdUnit: 'puntos',
  }),
  aucF: Object.freeze({
    label: 'AUC_F · fatiga residual de 0 a 4 h', short: 'AUC_F', unit: 'EVA·h', role: 'secondary',
    thresholdKey: 'aucThreshold', defaultThreshold: 20, min: 1, max: 400,
    caseText: (t) => `AUC_F ≥ ${t} EVA·h`, thresholdText: 'Caso: AUC_F ≥', thresholdUnit: 'EVA·h',
  }),
  t90: Object.freeze({
    label: 'T₉₀ · tiempo hasta recuperar el 90 %', short: 'T₉₀', unit: 'min', role: 'secondary',
    thresholdKey: 't90Threshold', defaultThreshold: 240, min: 30, max: 2160,
    caseText: (t) => `T₉₀ > ${t} min`, thresholdText: 'Caso: 90 % no recuperado a los', thresholdUnit: 'min',
  }),
  deltaE: Object.freeze({
    label: 'ΔE · cambio de esfuerzo (Borg CR10 post − pre)', short: 'ΔE', unit: 'Borg', role: 'secondary',
    thresholdKey: 'effortThreshold', defaultThreshold: 2, min: 1, max: 10,
    caseText: (t) => `ΔE ≥ ${t}`, thresholdText: 'Caso: aumento de esfuerzo ≥', thresholdUnit: 'puntos Borg',
  }),
  deltaCpps: Object.freeze({
    label: 'ΔCPPS · cambio acústico de la /a/ (post − pre)', short: 'ΔCPPS', unit: 'dB', role: 'secondary', drop: true,
    thresholdKey: 'cppsThreshold', defaultThreshold: 1, min: 1, max: 10,
    caseText: (t) => `ΔCPPS ≤ −${t} dB`, thresholdText: 'Caso: caída de CPPS ≥', thresholdUnit: 'dB',
  }),
});

const indices = (w) => recoveryIndices({ pre: w.fatigue?.pre ?? null, post: w.fatigue?.post ?? null, points: w.fatigue?.recovery ?? [] });
const orNaN = (v) => (Number.isFinite(v) ? v : NaN);

/** Value of the outcome for one workday; NaN when unknown (a censored T90 included). */
const change = (pre, post) => (Number.isFinite(pre) && Number.isFinite(post) ? post - pre : NaN);
const vowelCpps = (w, timepoint) => w.assessment?.results?.find((r) => r.timepoint === timepoint && r.task === 'VOWEL')?.cpps ?? NaN;

const nextMorning = (w) => w.fatigue?.recovery?.find((p) => p.slot === 'NEXT')?.value ?? NaN;

export function outcomeValue(w, outcome) {
  if (outcome === 'caseFunc') return change(w.fatigue?.pre ?? NaN, nextMorning(w));
  if (outcome === 'deltaF') return w.fatigue?.pre == null || w.fatigue?.post == null ? NaN : w.fatigue.post - w.fatigue.pre;
  if (outcome === 'deltaE') return change(w.assessment?.effortBorg?.pre, w.assessment?.effortBorg?.post);
  if (outcome === 'deltaCpps') return change(vowelCpps(w, 'PRE'), vowelCpps(w, 'POST'));
  const r = indices(w);
  if (outcome === 'aucF') return orNaN(r.aucF4h);
  if (outcome === 't90') return orNaN(r.t90Min);
  throw new RangeError(`unknown outcome ${outcome}`);
}

/**
 * 1 (case), 0 (control) or null (unknown). T90: a case when 90 % was not recovered by the
 * threshold, which a censored time shows only if the workday was followed that long; a
 * workday whose fatigue did not rise has nothing left to recover (a control).
 */
export function outcomeCase(w, outcome, threshold) {
  if (outcome === 'caseFunc') {
    const rise = outcomeValue(w, 'deltaF');
    if (!Number.isFinite(rise)) return null;
    if (rise < threshold) return 0; // no relevant fatigue: nothing to recover
    const left = outcomeValue(w, 'caseFunc');
    if (!Number.isFinite(left)) return null;
    return left >= CASE_FUNC.residualShare * rise ? 1 : 0;
  }
  if (outcome === 't90') {
    const r = indices(w);
    if (r.deltaF === null || !r.points.length) return null;
    if (r.deltaF <= 0) return 0;
    if (Number.isFinite(r.t90Min)) return r.t90Min > threshold ? 1 : 0;
    return r.horizonMin >= threshold ? 1 : null;
  }
  const v = outcomeValue(w, outcome);
  if (!Number.isFinite(v)) return null;
  if (OUTCOMES[outcome]?.drop) return v <= -threshold ? 1 : 0; // a fall of at least the threshold
  return v >= threshold ? 1 : 0;
}
