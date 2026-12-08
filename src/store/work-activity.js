// Job activity of the person measured (odd/tasks/pantallas-voz-laboral.md, S3): a closed list plus
// «Otra» with a short word, so Analítica can compare groups without spelling variants.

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

export const WORK_FIELDS = Object.freeze(['activity', 'other']);
export const MAX_OTHER_CHARS = 40;

/** Checks a `work` record: a known activity, and a short word only (and always) for «Otra». */
export function validateWork(work) {
  if (typeof work !== 'object' || work === null) throw new RangeError('work must be an object');
  for (const key of Object.keys(work)) if (!WORK_FIELDS.includes(key)) throw new RangeError(`unknown field work.${key}`);
  if (!Object.hasOwn(WORK_ACTIVITIES, work.activity)) throw new RangeError(`work.activity must be one of ${Object.keys(WORK_ACTIVITIES).join(', ')}, got ${work.activity}`);
  if (work.activity === 'otra') {
    if (typeof work.other !== 'string' || !work.other.trim() || work.other.length > MAX_OTHER_CHARS) throw new RangeError(`work.other must name the activity in 1-${MAX_OTHER_CHARS} characters`);
  } else if (work.other !== undefined) {
    throw new RangeError('work.other is only for the activity «otra»');
  }
  return work;
}

/** How an activity is shown: its label, or the word given for «Otra». */
export const workLabel = (work) => (work ? (work.activity === 'otra' ? `Otra: ${work.other}` : WORK_ACTIVITIES[work.activity] ?? work.activity) : 'Sin dato');
