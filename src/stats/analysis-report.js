// Reproducible analysis report of Analítica (document 09, FR-ICC-09/10, AC-ICC-08). It records
// the model version and parameters, a fingerprint of the dataset, the quality criteria, the
// methods and the limitations next to the results, so the same dataset and model give back the
// same outputs. Pure: the workdays are sorted by id first, so their order does not matter.
import { APP_VERSION } from '../app-config.js';
import { DEFAULT_MODEL_PARAMS } from '../math/dose-models.js';
import { quantile } from './descriptive.js';
import { caseCurve } from './case-curve.js';
import { sessionIcc } from './icc.js';
import { linearRegression, rocCurve, spearman, youden } from './inference.js';
import { CASE_FUNC, outcomeCase, outcomeValue } from './outcomes.js';

/** The dose model in use: provisional until frozen after validation (document 07). */
export const MODEL = Object.freeze({ id: 'MODEL_DK_v1.0', status: 'provisional', q: 2, params: DEFAULT_MODEL_PARAMS });

export const VALID_RATIO = 0.9;

/** JSON with the object keys sorted at every level, so equal content gives equal text. */
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().filter((k) => value[k] !== undefined).map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/** FNV-1a, 64 bit, as 16 hex digits: identifies content, it is not a security hash. */
function fnv64(text) {
  let h = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    h ^= BigInt(text.charCodeAt(i));
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

const byId = (workdays) => [...workdays].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/**
 * Fingerprint of what was measured or declared in each workday (identity, time, quality,
 * units, fatigue and recovery), not of the doses: those depend on the model, which has its own.
 */
export function datasetFingerprint(workdays) {
  const rows = byId(workdays).map((w) => [w.id, w.participantId, w.schoolId, w.classroom, w.date, w.startedAt, w.durationS, w.phonationS, w.validRatio, w.units ?? 'relative', w.algorithmVersion, w.fatigue ?? null]);
  return fnv64(canonical(rows));
}

/** Fingerprint of the dose model: its parameters and the exponent q. */
export function modelFingerprint({ params = MODEL.params, q = MODEL.q } = {}) {
  return fnv64(canonical({ params: { ...params }, q }));
}

const num = (v) => (Number.isFinite(v) ? v : null);
const numbers = (list) => (list ? list.map(num) : null);

function iccOf(workdays, value) {
  const r = sessionIcc(workdays.map((w) => ({ person: w.participantId, value: value(w) })));
  return { icc: r.icc, ci: r.ci, varBetween: r.varBetween, varWithin: r.varWithin, persons: r.persons, sessions: r.sessions, n0: r.n0, msBetween: r.msBetween, msWithin: r.msWithin, df1: r.df1, df2: r.df2 };
}

/**
 * @param {object[]} workdays the workdays on screen
 * @param {{dose: string, outcome: string, threshold: number, generatedAt: string}} options
 */
export function analysisReport(workdays, { dose, outcome, threshold, generatedAt }) {
  const list = byId(workdays);
  const perPerson = new Map();
  for (const w of list) perPerson.set(w.participantId, (perPerson.get(w.participantId) ?? 0) + 1);
  const valid = list.filter((w) => w.validRatio >= VALID_RATIO).length;
  const doses = list.map((w) => w.doses?.[dose]);
  const changes = list.map((w) => outcomeValue(w, outcome));
  const labels = list.map((w) => outcomeCase(w, outcome, threshold));
  const fit = linearRegression(doses, changes);
  const models = [...new Set(list.flatMap((w) => Object.keys(w.doses ?? {})))].filter((m) => list.some((w) => Number.isFinite(w.doses[m]))).sort();
  const rocs = Object.fromEntries(models.map((m) => [m, rocCurve(list.map((w) => w.doses[m]), labels)]));
  const best = rocs[dose] ? youden(rocs[dose]) : null;
  return {
    format: 'vd-analytics-report/1',
    generatedAt,
    app: { version: APP_VERSION },
    model: { id: MODEL.id, status: MODEL.status, q: MODEL.q, comparator: 'none', params: { ...MODEL.params }, fingerprint: modelFingerprint() },
    caseRule: { id: CASE_FUNC.id, status: CASE_FUNC.status, residualShare: CASE_FUNC.residualShare, rule: CASE_FUNC.rule },
    dataset: {
      fingerprint: datasetFingerprint(list),
      persons: perPerson.size,
      sessions: list.length,
      schools: new Set(list.map((w) => w.schoolId)).size,
      medianSessionsPerPerson: perPerson.size ? quantile([...perPerson.values()], 0.5) : null,
      valid,
      qualityLosses: list.length - valid,
      units: [...new Set(list.map((w) => w.units ?? 'relative'))].sort(),
      workdayIds: list.map((w) => w.id),
    },
    quality: {
      validRule: `jornada válida: al menos el ${100 * VALID_RATIO} % del tiempo clasificado con certeza (validRatio ≥ ${String(VALID_RATIO).replace('.', ',')})`,
      included: 'todas las jornadas a la vista, válidas o no; en cada indicador, solo las que tienen ese dato',
    },
    analysis: { dose, outcome, threshold },
    results: {
      icc: {
        dk: iccOf(list, (w) => w.doses?.[dose]),
        deltaF: iccOf(list, (w) => outcomeValue(w, 'deltaF')),
        t90: iccOf(list, (w) => outcomeValue(w, 't90')),
        aucF: iccOf(list, (w) => outcomeValue(w, 'aucF')),
      },
      doseResponse: { n: fit.n, slope: num(fit.slope), intercept: num(fit.intercept), r2: num(fit.r2), spearman: num(spearman(doses, changes)) },
      roc: Object.fromEntries(models.map((m) => [m, { auc: num(rocs[m].auc), ci: numbers(rocs[m].ci), positives: rocs[m].positives, negatives: rocs[m].negatives }])),
      caseCurve: (({ fit, bins }) => ({ intercept: fit?.intercept ?? null, slope: fit?.slope ?? null, n: fit?.n ?? 0, cases: fit?.cases ?? 0, bins }))(caseCurve(list, { dose, outcome, threshold })),
      youden: best ? { threshold: best.threshold, j: best.j, sensitivity: best.sensitivity, specificity: best.specificity } : null,
    },
    methods: {
      icc: 'Intercepto aleatorio por persona, Y = μ + bᵢ + eᵢⱼ, por ANOVA de un factor; σ²entre = máx(0, (MS entre − MS intra)/n₀), ICC = σ²entre/(σ²entre + σ²intra); IC 95 % de Searle con F(N − 1, n − N), acotado a [0, 1].',
      caseCurve: 'Regresión logística del caso (0/1 por jornada) sobre la dosis (Newton-Raphson), banda de Wald al 95 % sobre el logit; % de jornadas caso en 10 tramos de igual cantidad según la dosis, con IC 95 % de Wilson. Jornadas tratadas como independientes.',
      doseResponse: 'Regresión lineal (OLS) del desenlace sobre la dosis y rho de Spearman, con jornadas tratadas como independientes.',
      roc: 'AUC de Mann-Whitney con IC 95 % de Hanley-McNeil; corte de Youden con empates a la mayor sensibilidad.',
    },
    limitations: [
      'El ICC no incluye el nivel lugar de trabajo ni covariables: el modelo mixto completo está pendiente.',
      'La regresión y las ROC tratan cada jornada como independiente, aunque una persona aporte varias.',
      'Las AUC y el corte de Youden son aparentes, sobre la misma muestra: falta validación agrupada por persona o lugar de trabajo.',
      'El ICC describe dónde se concentra la variabilidad; no es un indicador de riesgo ni prueba una causa.',
      `El modelo ${MODEL.id} es provisional hasta congelarlo después de validarlo.`,
    ],
  };
}
