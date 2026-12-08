#!/usr/bin/env node
// Loads a simulated study into the study's Supabase database (odd/tasks/simulacion-supabase.md, T3):
// 4 schools x 30 teachers, one workday of 4 h each (as the protocol measures), with their frames,
// questionnaires, next-morning fatigue, schedules and Dirección cache, every code starting with
// SIM-. The fatigue follows a known memory dose by default (--efecto=d0: the load rate D0 only).
// Run it on your own computer:
//
//   node scripts/simular-en-supabase.mjs --dry-run      # generates everything, uploads nothing
//   SUPABASE_SECRET_KEY=... node scripts/simular-en-supabase.mjs           # replaces the simulation
//   SUPABASE_SECRET_KEY=... node scripts/simular-en-supabase.mjs --efecto=d0  # fatigue from D0 only
//   SUPABASE_SECRET_KEY=... node scripts/simular-en-supabase.mjs --borrar  # removes it
//
// Instead of SUPABASE_SECRET_KEY, the key can be pasted into clave-simulacion.txt (repository root,
// ignored by git); delete that file when done.
//
// The secret key (Project Settings > API Keys > secret) bypasses the access rules, so it is read
// only from the environment, never printed and never stored. Only rows with SIM- codes are written
// or deleted. SUPABASE_URL defaults to the project in src/app-config.js. Times are generated in the
// study's time zone (America/Argentina/Buenos_Aires), whatever the computer's, so the schedule bar
// lines up with the voice in the app.
process.env.TZ = 'America/Argentina/Buenos_Aires';
import { readFileSync } from 'node:fs';
import { APP_CONFIG } from '../src/app-config.js';
import { SIM_PREFIX, simulationPlan, simulateWorkday } from '../src/sim/study-simulation.js';
import { TABLE_ORDER, planRows, workdayRows } from '../src/sim/simulation-rows.js';
import { isSecretKey } from '../src/store/sync-settings.js';
import { outcomeCase } from '../src/stats/outcomes.js';

const args = new Set(process.argv.slice(2));
const dryRun = args.has('--dry-run');
const remove = args.has('--borrar');
const effect = args.has('--efecto=d0') ? 'none' : 'memory';
const url = (process.env.SUPABASE_URL ?? APP_CONFIG.supabaseUrl).replace(/\/+$/, '');
// A key pasted into `read` can carry the terminal's bracketed-paste marks (ESC[200~ … ESC[201~),
// a carriage return or spaces: they are removed before the key is checked or used.
const cleanKey = (value) => value.replace(/\u001b\[20[01]~/g, '').replace(/[\s\u0000-\u001f]/g, '');
// Without the environment variable, the key can be pasted into clave-simulacion.txt at the root of
// the repository (git ignores it): a text editor pastes reliably where a terminal prompt may not.
const KEY_FILE = new URL('../clave-simulacion.txt', import.meta.url);
function keyFromFile() {
  try {
    return readFileSync(KEY_FILE, 'utf8').replace(/^\s*SUPABASE_SECRET_KEY\s*=\s*/, '');
  } catch {
    return '';
  }
}
const key = cleanKey(process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || keyFromFile());
const MB = (chars) => `${(chars / 1e6).toFixed(1)} MB`;

function fail(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

async function rest(method, path, body, prefer) {
  const res = await fetch(`${url}/rest/v1/${path}`, {
    method,
    headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json', ...(prefer ? { prefer } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!res.ok) {
    const text = (await res.text()).slice(0, 300);
    throw new Error(`${method} ${path.split('?')[0]}: ${res.status} ${text}`);
  }
}

async function restJson(path) {
  const res = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key, authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`GET ${path.split('?')[0]}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

const like = `like.${SIM_PREFIX}*`;

/**
 * Deletes the SIM- workdays one by one, their frames first: removing them all in one statement
 * cascades to every frame part and can pass the database statement timeout. Their answers go by
 * cascade. Then the schedules and consents.
 */
async function removeSimulatedData() {
  const workdays = await restJson(`workdays?select=sync_key&or=(school_id.${like},participant_id.${like})`);
  for (const [i, { sync_key: syncKey }] of workdays.entries()) {
    const k = encodeURIComponent(syncKey);
    await rest('DELETE', `frames?sync_key=eq.${k}`);
    await rest('DELETE', `workdays?sync_key=eq.${k}`);
    process.stdout.write(`\rBorradas ${i + 1} de ${workdays.length} jornadas anteriores`);
  }
  if (workdays.length) process.stdout.write('\n');
  await rest('DELETE', `schedules?participant_id=${like}`);
  await rest('DELETE', `consents?participant_id=${like}`);
}

/** Deletes every SIM- row, also the codes and the test accounts' roles on them. */
async function removeSimulation() {
  await removeSimulatedData();
  await rest('DELETE', `members?or=(participant_id.${like},school_id.${like})`);
  await rest('DELETE', `participants?participant_id=${like}`);
  await rest('DELETE', `schools?school_id=${like}`);
}

/** Schools and participants are kept across reloads (the test accounts' roles point at them). */
const UPSERTED = new Set(['schools', 'participants']);

async function insertRows(table, rows) {
  if (table === 'frames') {
    for (const row of rows) await rest('POST', 'frames', row, 'return=minimal'); // one part per request (< 2 MB)
    return;
  }
  const prefer = UPSERTED.has(table) ? 'resolution=merge-duplicates,return=minimal' : 'return=minimal';
  for (let i = 0; i < rows.length; i += 500) await rest('POST', table, rows.slice(i, i + 500), prefer);
}

async function main() {
  if (dryRun && remove) fail('--dry-run y --borrar no van juntos: la prueba sin subir nunca toca la base. Usá uno de los dos.');
  if (!dryRun) {
    if (!key) fail('Falta la clave secreta: pegala en clave-simulacion.txt (en la carpeta del repositorio) o usá SUPABASE_SECRET_KEY=... node scripts/simular-en-supabase.mjs (o --dry-run para probar sin subir).');
    if (!isSecretKey(key)) fail('Esa no es la clave secreta (empieza con sb_secret_ o es la service_role). La clave pública no puede escribir datos simulados.');
    if (!url.startsWith('https://')) fail(`La URL de Supabase tiene que ser https: ${url}`);
  }
  if (remove) {
    await removeSimulation();
    console.log('Simulación borrada: se quitaron todas las escuelas, docentes y jornadas con código SIM-.');
    return;
  }

  const plan = simulationPlan({ effect });
  console.log(`Simulación: ${plan.schools.length} escuelas, ${plan.teachers.length} docentes, ${plan.workdays.length} jornadas de ${plan.hours} h entre ${plan.dates[0]} y ${plan.dates.at(-1)}; la fatiga depende ${effect === 'memory' ? 'de la memoria (β = 1/120 s⁻¹)' : 'solo de D0'}.`);
  if (!dryRun) {
    console.log('Reemplazando la simulación anterior, si había (las cuentas de prueba vinculadas se conservan)...');
    await removeSimulatedData();
    const base = planRows(plan);
    for (const table of TABLE_ORDER) if (base[table]) await insertRows(table, base[table]);
  }
  let chars = 0;
  let cases = 0;
  let controls = 0;
  let phonation = 0;
  let count = 0;
  for (const { t, d } of plan.workdays) {
    const { workday, frames } = simulateWorkday(plan, t, d);
    const rows = await workdayRows(workday, frames);
    chars += rows.frames.reduce((sum, r) => sum + r.data.length, 0);
    const label = outcomeCase(workday, 'caseFunc', 20);
    if (label === 1) cases += 1;
    if (label === 0) controls += 1;
    phonation += workday.phonationS / workday.durationS;
    count += 1;
    if (!dryRun) for (const table of TABLE_ORDER) if (rows[table]) await insertRows(table, rows[table]);
    process.stdout.write(`\r${dryRun ? 'Generadas' : 'Cargadas'} ${count} de ${plan.workdays.length} jornadas`);
  }
  console.log(`\nTramas: ${MB(chars)} en la base · fonación media ${(100 * phonation / count).toFixed(0)} % · caso funcional (CASE_FUNC_v0.1, umbral 20): ${cases} casos, ${controls} controles, ${count - cases - controls} sin dato.`);
  if (dryRun) {
    console.log('Prueba sin subir: no se escribió nada en la base.');
    return;
  }
  const first = plan.teachers[0];
  console.log(`Listo. Para mirarla con tus cuentas de prueba (SQL Editor):
  insert into public.members (user_id, role, school_id, participant_id)
  values ((select id from auth.users where email = 'CORREO_DOCENTE'), 'teacher', '${first.schoolId}', '${first.participantId}');
  insert into public.members (user_id, role, school_id)
  values ((select id from auth.users where email = 'CORREO_DIRECTORA'), 'director', '${first.schoolId}');
Para borrarla: node scripts/simular-en-supabase.mjs --borrar (o supabase/simulation_cleanup.sql).`);
}

main().catch((error) => fail(`No se pudo terminar: ${error.message.replaceAll(key || '\u0000', '[clave]')}
La base puede haber quedado con una simulación a medias: volvé a correr el script (reemplaza lo anterior) o usá --borrar.`));
