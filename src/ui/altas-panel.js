// «Altas» tab of the computer view (odd/tasks/altas-responsable.md, S1-S3): the study lead creates
// worker and director accounts, one by one or from the pre-formatted workbook (.xlsx, CSV) or a
// JSON file in the API format `vd-altas/1`. Rows go to the Edge Function `altas` in batches; the
// server invites each email and turns each CUIL into its pseudonym. The CUIL is shown masked and is
// dropped from the page once sent.
import { readXlsx, altasTemplate, ALTAS_TEMPLATE } from '../import/xlsx.js';
import { parseCsv } from '../import/csv.js';

export const ALTAS_FORMAT = 'vd-altas/1';
export const BATCH_ROWS = 200; // the server's MAX_ROWS

const COLUMNS = { email: 'correo', cuil: 'cuil', cuit: 'cuit', workplace: 'lugar_de_trabajo', role: 'rol' };
const REQUIRED = ['email', 'cuit', 'role'];
const ROLE_WORDS = { trabajador: 'worker', trabajadora: 'worker', worker: 'worker', direccion: 'director', director: 'director', directora: 'director' };
const fold = (s) => String(s ?? '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/** API rows from a table whose first row names the columns of the template (any order). */
export function rowsFromTable(table) {
  const [head, ...body] = table ?? [];
  if (!head?.length) return { rows: [], errors: ['La planilla está vacía.'] };
  const at = Object.fromEntries(Object.entries(COLUMNS).map(([k, name]) => [k, head.findIndex((h) => fold(h) === name)]));
  const missing = REQUIRED.filter((k) => at[k] < 0).map((k) => COLUMNS[k]);
  if (missing.length) return { rows: [], errors: [`Faltan columnas: ${missing.join(', ')}. Usá la planilla modelo.`] };
  const cell = (r, k) => (at[k] < 0 ? '' : String(r[at[k]] ?? '').trim());
  const rows = body
    .filter((r) => r.some((c) => String(c ?? '').trim() !== ''))
    .map((r) => ({ email: cell(r, 'email'), cuil: cell(r, 'cuil'), cuit: cell(r, 'cuit'), workplace: cell(r, 'workplace'), role: ROLE_WORDS[fold(cell(r, 'role'))] ?? cell(r, 'role') }));
  return { rows, errors: rows.length ? [] : ['La planilla no tiene filas debajo de los títulos.'] };
}

/** API rows from a JSON file in the format vd-altas/1. */
export function rowsFromJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { rows: [], errors: ['El archivo no es un JSON válido.'] };
  }
  if (data?.format !== ALTAS_FORMAT || !Array.isArray(data.rows)) return { rows: [], errors: [`El JSON tiene que tener "format": "${ALTAS_FORMAT}" y una lista "rows".`] };
  const rows = data.rows.filter((r) => r && typeof r === 'object' && !Array.isArray(r));
  return { rows, errors: rows.length === data.rows.length ? [] : ['Se saltearon filas que no son objetos.'] };
}

/** API rows from an imported file, by its name: .xlsx, .csv or .json. */
export async function rowsFromFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.xlsx')) {
    try {
      return rowsFromTable(await readXlsx(await file.arrayBuffer()));
    } catch {
      return { rows: [], errors: ['No se pudo leer el Excel: guardalo como .xlsx y probá de nuevo.'] };
    }
  }
  if (name.endsWith('.csv')) return rowsFromTable(parseCsv(await file.text()));
  if (name.endsWith('.json')) return rowsFromJson(await file.text());
  return { rows: [], errors: ['Elegí un archivo .xlsx, .csv o .json.'] };
}

/** «•••••••• 786»: enough to recognize the row, not the CUIL. */
export function maskCuil(cuil) {
  const digits = String(cuil ?? '').replace(/\D/g, '');
  return digits ? `•••••••• ${digits.slice(-3)}` : '';
}

/**
 * Sends the rows to the Edge Function in batches; results are numbered across batches. A refused
 * batch (not a lead, session expired, server down) marks its rows and the rest with the reason.
 */
export async function sendAltas(auth, rows, { redirectTo = null, onProgress = () => {} } = {}) {
  const results = [];
  for (let start = 0; start < rows.length; start += BATCH_ROWS) {
    const batch = rows.slice(start, start + BATCH_ROWS);
    try {
      const answer = await auth.fn('altas', { format: ALTAS_FORMAT, redirectTo, rows: batch });
      results.push(...answer.results.map((r) => ({ ...r, row: r.row + start })));
    } catch (err) {
      const message = err?.code === 'expired' ? 'Entrá con tu cuenta de responsable (botón «Entrar»).'
        : err?.code === 'network' ? 'Sin conexión: probá de nuevo cuando tengas conexión.'
          : err?.message || 'No se pudo enviar.';
      results.push(...rows.slice(start).map((r, i) => ({ row: start + i + 1, email: String(r.email ?? ''), status: 'error', message })));
      onProgress(rows.length);
      return results;
    }
    onProgress(start + batch.length);
  }
  return results;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const STATUS = { created: 'Alta hecha', exists: 'Ya estaba', error: 'Error' };
const ROLE_LABEL = { worker: 'Trabajador', director: 'Dirección' };

/**
 * Builds the tab inside `root`.
 * @param {{ root: HTMLElement, auth: { fn: Function, configured: boolean }, download: (blob: Blob, name: string) => void, redirectTo: () => string }} deps
 */
export function createAltasPanel({ root, auth, download, redirectTo }) {
  root.innerHTML = `
    <section class="panel altas">
      <h2>Altas de cuentas</h2>
      <p class="hint">Crea cuentas de trabajador y de dirección. A cada correo le llega una invitación para entrar a la app. El CUIL no se guarda: el servidor lo convierte en el código seudónimo del trabajador.</p>
      <h3>Una persona</h3>
      <form class="altas-one" data-altas-one>
        <label>Correo<input name="email" type="email" autocomplete="off" required /></label>
        <label>Rol<select name="role"><option value="worker">Trabajador</option><option value="director">Dirección</option></select></label>
        <label data-cuil>CUIL Trabajador<input name="cuil" type="text" inputmode="numeric" data-digits maxlength="13" placeholder="20123456786" autocomplete="off" /></label>
        <label>CUIT Contrato<input name="cuit" type="text" inputmode="numeric" data-digits maxlength="13" placeholder="30123456789" autocomplete="off" required /></label>
        <label>Lugar de trabajo (opcional)<input name="workplace" type="text" maxlength="120" autocomplete="off" /></label>
        <button type="submit" class="btn">Dar de alta</button>
      </form>
      <h3>Varias personas</h3>
      <p class="hint">Descargá la planilla modelo, completá una persona por fila y elegila. También se acepta CSV con las mismas columnas, o JSON en el formato <code>${ALTAS_FORMAT}</code> de la API.</p>
      <div class="altas-import">
        <button type="button" class="btn" data-altas-template>Descargar planilla modelo (.xlsx)</button>
        <label class="btn secondary">Elegir archivo<input type="file" accept=".xlsx,.csv,.json" data-altas-file hidden /></label>
        <button type="button" class="btn" data-altas-send disabled>Dar de alta</button>
      </div>
      <p class="message" data-altas-status role="status" aria-live="polite"></p>
      <div data-altas-preview></div>
      <div data-altas-results></div>
    </section>`;
  const q = (sel) => root.querySelector(sel);
  const form = q('[data-altas-one]');
  const status = q('[data-altas-status]');
  let pending = [];

  const refreshRole = () => { q('[data-cuil]').hidden = form.elements.role.value !== 'worker'; };
  form.elements.role.addEventListener('change', refreshRole);
  refreshRole();

  function showRows(rows) {
    q('[data-altas-preview]').innerHTML = rows.length ? `
      <table class="table altas-table"><caption>${rows.length} ${rows.length === 1 ? 'persona' : 'personas'} para dar de alta</caption>
        <thead><tr><th>Fila</th><th>Correo</th><th>Rol</th><th>CUIL</th><th>CUIT</th><th>Lugar de trabajo</th></tr></thead>
        <tbody>${rows.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.email)}</td><td>${esc(ROLE_LABEL[r.role] ?? r.role)}</td><td>${esc(maskCuil(r.cuil))}</td><td>${esc(r.cuit)}</td><td>${esc(r.workplace)}</td></tr>`).join('')}</tbody>
      </table>` : '';
  }
  function showResults(results) {
    const count = (s) => results.filter((r) => r.status === s).length;
    status.textContent = `Listo: ${count('created')} altas, ${count('exists')} ya estaban, ${count('error')} con error.`;
    q('[data-altas-results]').innerHTML = `
      <table class="table altas-table"><caption>Resultado</caption>
        <thead><tr><th>Fila</th><th>Correo</th><th>Estado</th><th>Detalle</th></tr></thead>
        <tbody>${results.map((r) => `<tr data-status="${esc(r.status)}"><td>${r.row}</td><td>${esc(r.email)}</td><td>${esc(STATUS[r.status] ?? r.status)}</td><td>${esc(r.message)}</td></tr>`).join('')}</tbody>
      </table>`;
  }
  async function send(rows) {
    if (!auth.configured) {
      status.textContent = 'La app no tiene configurada la base del estudio.';
      return;
    }
    status.textContent = `Enviando 0 de ${rows.length}…`;
    const results = await sendAltas(auth, rows, { redirectTo: redirectTo(), onProgress: (done) => { status.textContent = `Enviando ${done} de ${rows.length}…`; } });
    showResults(results);
  }

  q('[data-altas-template]').addEventListener('click', () => {
    download(new Blob([altasTemplate()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), ALTAS_TEMPLATE.fileName);
  });
  q('[data-altas-file]').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const { rows, errors } = await rowsFromFile(file);
    pending = rows;
    showRows(rows);
    q('[data-altas-results]').innerHTML = '';
    q('[data-altas-send]').disabled = !rows.length;
    status.textContent = errors.length ? errors.join(' ') : `${rows.length} ${rows.length === 1 ? 'fila lista' : 'filas listas'}: revisalas y tocá «Dar de alta».`;
  });
  q('[data-altas-send]').addEventListener('click', async () => {
    const rows = pending;
    pending = []; // the CUILs leave the page with this send
    q('[data-altas-send]').disabled = true;
    showRows([]);
    await send(rows);
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = form.elements;
    const row = { email: f.email.value.trim(), cuil: f.role.value === 'worker' ? f.cuil.value.trim() : '', cuit: f.cuit.value.trim(), workplace: f.workplace.value.trim(), role: f.role.value };
    f.cuil.value = '';
    await send([row]);
    if (q('[data-altas-results] [data-status="created"], [data-altas-results] [data-status="exists"]')) form.reset();
    refreshRole();
  });
}
