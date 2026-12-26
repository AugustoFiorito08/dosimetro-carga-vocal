// Job activity of the person measured (odd/tasks/pantallas-voz-laboral.md, S3): a closed list plus
// «Otra», so Analítica can compare groups without spelling variants. Each workday also carries the
// CIUO-88 code of the job (odd/tasks/cuil-seudonimo-ciuo.md, S2): only the 4 digits are stored.
// «Otra» used to need a short word (`other`); older records keep it, new ones name it by the code.
import { isCiuo88, ciuo88Title } from './ciuo88.js';

export const WORK_ACTIVITIES = Object.freeze({
  docente_inicial: 'Docente de nivel inicial',
  docente_primaria: 'Docente de primaria',
  docente_secundaria: 'Docente de secundaria',
  docente_universitaria: 'Docente universitaria/o',
  call_center: 'Atención telefónica / call center',
  ventas_atencion: 'Ventas y atención al público',
  locucion_medios: 'Locución y medios',
  canto: 'Canto',
  salud: 'Salud',
  otra: 'Otra',
});

export const WORK_FIELDS = Object.freeze(['activity', 'other', 'ciuo']);
export const MAX_OTHER_CHARS = 40;

/** Checks a `work` record: a known activity, a CIUO-88 code when present, and a short word only for «Otra» (which needs the word or the code). */
export function validateWork(work) {
  if (typeof work !== 'object' || work === null) throw new RangeError('work must be an object');
  for (const key of Object.keys(work)) if (!WORK_FIELDS.includes(key)) throw new RangeError(`unknown field work.${key}`);
  if (!Object.hasOwn(WORK_ACTIVITIES, work.activity)) throw new RangeError(`work.activity must be one of ${Object.keys(WORK_ACTIVITIES).join(', ')}, got ${work.activity}`);
  if (work.ciuo !== undefined && !isCiuo88(work.ciuo)) throw new RangeError(`work.ciuo must be a 4-digit CIUO-88 code of the list, got ${work.ciuo}`);
  if (work.activity === 'otra') {
    const hasWord = work.other !== undefined;
    if (hasWord && (typeof work.other !== 'string' || !work.other.trim() || work.other.length > MAX_OTHER_CHARS)) throw new RangeError(`work.other must name the activity in 1-${MAX_OTHER_CHARS} characters`);
    if (!hasWord && work.ciuo === undefined) throw new RangeError('work.other or work.ciuo must name the activity «otra»');
  } else if (work.other !== undefined) {
    throw new RangeError('work.other is only for the activity «otra»');
  }
  return work;
}

/**
 * The `work` of a workday from «Tus datos»: the job chosen, its CIUO code when there is one and, for «Otra»,
 * the short word. The phone no longer asks the CIUO (own account), so the job alone is kept. Null in
 * Laboratorio, which asks no job, or with none chosen; throws for «Otra» without the word or a code.
 */
export function workFromForm({ activity, ciuo = '', other = '', lab = false }) {
  if (lab || !activity) return null;
  const word = String(other ?? '').trim();
  return validateWork({
    activity,
    ...(ciuo ? { ciuo } : {}),
    ...(activity === 'otra' && word ? { other: word } : {}),
  });
}

/** How an activity is shown: its label (or the word given for «Otra») and its CIUO code. */
export function workLabel(work) {
  if (!work) return 'Sin dato';
  const name = work.activity === 'otra' ? (work.other ? `Otra: ${work.other}` : 'Otra') : WORK_ACTIVITIES[work.activity] ?? work.activity;
  return work.ciuo ? `${name} · CIUO ${work.ciuo}` : name;
}

/** «2331 · Maestros de nivel superior…» for a list or a tooltip; the code alone when unknown. */
export const ciuoLabel = (code) => (ciuo88Title(code) ? `${code} · ${ciuo88Title(code)}` : String(code ?? ''));
