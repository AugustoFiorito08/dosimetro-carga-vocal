// Dashboard controller: chooses the data source (stored workdays or the simulated set),
// keeps the filter state of each tab and re-renders a tab when it is shown or changed.
import { withWorkTime } from '../../stats/vocal-velocity.js';
import { generateDemoWorkdays, withDemoWorkTime } from '../../store/demo-data.js';
import { addRecoveryPoint } from '../../store/recovery.js';
import { recoveryCalendar } from '../../store/recovery-reminders.js';
import { exportWorkdays, importWorkdays } from '../../store/workday-io.js';
import { syncKey } from '../../store/workday-sync.js';
import { UNIT_LABELS, selectByUnits } from './aggregate.js';
import { directorSummary } from '../../stats/director-summary.js';
import { analyticsSample, exactBody, labSearchBody, labSearchKey, modelSearchBody, paramText, recomputeBody, recomputeState, renderAnalytics, renderDirector, renderTeacher, reportFile, searchKey, summariesCsv } from './views.js';
import { modelSearch } from '../../stats/model-search.js';
import { LAB_OUTCOMES, labModelSearch } from '../../stats/lab-analysis.js';
import { OUTCOMES } from '../../stats/outcomes.js';
import { recomputeParams } from '../../stats/dose-recompute.js';
import { A0_FACTOR_RANGE, Q_RANGE } from '../../stats/exact-recompute.js';

const RENDERERS = { teacher: renderTeacher, director: renderDirector, analytics: renderAnalytics };

/**
 * @param {{ roots: Record<'teacher' | 'director' | 'analytics', HTMLElement>, bar: HTMLElement,
 *   repository: object, download: (text: string, name: string, type: string) => void, say: (text: string, tone?: string) => void,
 *   reminders?: { enable: () => Promise<string>, refresh: () => void },
 *   remote?: { list: () => Promise<object[]>, saveRecovery: (workday: object, point: object) => Promise<void> } | null,
 *   onOpenScore?: (workday: object) => void,
 *   director?: (() => { summary: (params: object) => Promise<object> } | null),
 *   framesOf?: (workday: object) => Promise<{ header: object, frames: object } | null>,
 *   exact?: (items: object[], options: object) => object[] }} deps
 *   framesOf / exact: the exact recomputation of Analítica from the frames (T6).
 *   director: Dirección computed in the database for a signed-in director or analyst (T5); without
 *   it the summary is computed here from the workdays in view (the simulated data).
 *   remote: the signed-in teacher's workdays in the database (odd/tasks/base-por-roles.md, T4),
 *   shown with the ones on this phone; those already here are not repeated.
 */
export function createBoards({ roots, bar, repository, download, say, reminders, remote = null, onOpenScore, director = () => null, framesOf = null, exact = null, schedules = null }) {
  const shared = { dose: 'none', caseThreshold: 20 };
  const state = { teacher: Object.create(shared), director: Object.create(shared), analytics: shared };
  let source = 'real';
  let demo = null;
  let visible = null;
  let units = null; // null: the units of the most recent workday
  const shown = {}; // workdays on screen per tab, for the recomputation panel
  const searches = new Map(); // automatic model search per data and case threshold (searchKey)
  let searchShown = null;

  /**
   * Analítica: the automatic model and cut search runs by itself in the background, once per data
   * on screen and case threshold; a known result is reused (odd/tasks/busqueda-modelo.md, S5).
   */
  function startSearch(list) {
    const st = state.analytics;
    // «Laboratorio» runs the within-person search of the laboratory sessions instead (odd/tasks/modo-laboratorio.md).
    const lab = Boolean(st.lab);
    const threshold = st.funcThreshold ?? OUTCOMES.caseFunc.defaultThreshold;
    const outcome = LAB_OUTCOMES.includes(st.outcome) ? st.outcome : 'deltaF';
    const key = lab ? labSearchKey(list, outcome) : searchKey(list, threshold);
    searchShown = key;
    const show = (entry) => {
      if (searchShown !== key) return;
      const node = roots.analytics.querySelector(lab ? '[data-lab-search]' : '[data-model-search]');
      if (lab) {
        st.labSearch = { key, ...entry };
        if (node) node.innerHTML = labSearchBody(st.labSearch);
      } else {
        st.modelSearch = { key, ...entry };
        if (node) node.innerHTML = modelSearchBody(st.modelSearch);
      }
    };
    const known = searches.get(key);
    if (known) return show(known);
    const entry = { progress: [0, 0] };
    searches.set(key, entry);
    show(entry);
    (lab ? labModelSearch : modelSearch)(list, {
      threshold,
      outcome,
      pause: () => new Promise((resolve) => { setTimeout(resolve, 0); }), // keep the page responsive
      onProgress: (done, total) => { entry.progress = [done, total]; show(entry); },
    }).then((result) => {
      entry.result = result;
      delete entry.progress;
      show(entry);
    }).catch((error) => {
      entry.error = error.message;
      searches.delete(key); // try again next time
      show(entry);
    });
  }

  /** The workdays with T_j from each person's work schedule (V_v = D / T_j, spec §12.3). */
  async function withSchedules(list) {
    if (!schedules) return list;
    const byPerson = {};
    for (const id of new Set(list.map((w) => w.participantId))) {
      try { byPerson[id] = await schedules(id); } catch { byPerson[id] = []; }
    }
    return withWorkTime(list, byPerson);
  }

  async function workdays() {
    if (source === 'demo') return (demo ??= withDemoWorkTime(generateDemoWorkdays()));
    return withSchedules(await storedWorkdays());
  }

  async function storedWorkdays() {
    const local = await repository.list();
    if (!remote) return local;
    const here = new Set(local.map(syncKey));
    let stored = [];
    try {
      const count = bar.querySelector('[data-count]');
      stored = await remote.list({
        except: here,
        onProgress: (done, total) => {
          if (count && total) count.textContent = `Cargando jornadas de la base: ${done} de ${total}…`;
        },
      });
      if (remote.skipped?.()) say(`${remote.skipped()} jornada(s) del estudio todavía no tienen todos sus datos por trama: aparecen cuando terminen de llegar.`);
    } catch (error) {
      say(`No se pudieron leer tus jornadas del estudio: ${error.code === 'network' ? 'sin conexión' : error.message}. Se muestran las de este celular.`, 'error');
    }
    return [...local, ...stored];
  }
  const shownWorkday = (tab) => shown[tab]?.find((w) => w.id === state[tab].workdayId) ?? null;

  /** Dirección: a summary of aggregates, from the database when signed in, else from the data here. */
  async function renderDirectorTab() {
    const st = state.director;
    const params = { school: st.school, week: st.week, units, dose: st.dose, caseThreshold: st.caseThreshold };
    const remoteDirector = source === 'demo' ? null : director();
    let summary;
    try {
      summary = remoteDirector
        ? await remoteDirector.summary(params)
        : directorSummary(source === 'demo' ? (demo ??= withDemoWorkTime(generateDemoWorkdays())) : await repository.list(), params);
    } catch (error) {
      say(`No se pudo leer el tablero de Dirección: ${error.code === 'network' ? 'sin conexión' : error.message}.`, 'error');
      summary = null;
    }
    const available = summary?.available ?? [];
    const select = bar.querySelector('[data-units]');
    select.replaceChildren(...available.map(({ units: u, count }) => new Option(`${UNIT_LABELS[u] ?? u} (${count})`, u, false, u === summary.units)));
    bar.querySelector('[data-units-wrap]').hidden = available.length < 2;
    bar.querySelector('[data-count]').textContent = summary ? `${summary.workdays} jornadas esta semana` : '';
    bar.querySelector('[data-demo-banner]').hidden = source !== 'demo';
    renderDirector(roots.director, summary, st);
  }

  async function render(tab = visible) {
    if (!tab) return;
    if (tab === 'director') return renderDirectorTab();
    if (source === 'real' && remote) bar.querySelector('[data-count]').textContent = 'Cargando jornadas…';
    const all = await workdays();
    // Doses in different units are on different scales: one units value per view.
    const selection = selectByUnits(all, units);
    const select = bar.querySelector('[data-units]');
    select.replaceChildren(...selection.available.map(({ units: u, count }) => new Option(`${UNIT_LABELS[u] ?? u} (${count})`, u, false, u === selection.units)));
    bar.querySelector('[data-units-wrap]').hidden = selection.available.length < 2;
    bar.querySelector('[data-count]').textContent = `${selection.workdays.length} jornadas${selection.excluded ? ` · ${selection.excluded} con otras unidades, no incluidas` : ''}`;
    bar.querySelector('[data-demo-banner]').hidden = source !== 'demo';
    if (tab === 'teacher') state.teacher.notificationPermission = globalThis.Notification?.permission ?? 'unsupported';
    shown[tab] = selection.workdays;
    RENDERERS[tab](roots[tab], selection.workdays, state[tab]);
    if (tab === 'analytics') startSearch(analyticsSample(selection.workdays, state.analytics).workdays);
  }

  async function saveRecovery(tab, root, slot) {
    if (source !== 'real') return;
    const value = Number(root.querySelector('[data-recovery-value]')?.value);
    try {
      const local = await repository.get(state[tab].workdayId);
      const stored = local ? null : shownWorkday(tab);
      if (!local && stored?.source !== 'remote') throw new RangeError('workday not found');
      if (local) await repository.save(addRecoveryPoint(local, { slot, value, at: new Date() }));
      else {
        // Only in the database: the point is written there directly (RLS lets her write her own).
        const point = addRecoveryPoint({ ...stored, source: 'live' }, { slot, value, at: new Date() }).fatigue.recovery.find((p) => p.slot === slot);
        await remote.saveRecovery(stored, point);
      }
      say(`Fatiga de recuperación registrada: ${value}/100.`);
      reminders?.refresh();
    } catch (error) {
      say(`No se pudo registrar la recuperación: ${/not open|already/.test(error.message) ? 'ese momento ya no está abierto o ya tiene un registro.' : error.message}`, 'error');
    }
    render(tab);
  }

  /** Exact recomputation of the workdays in view from their frames, on request (T6). */
  async function runExact(tab, root, button) {
    const body = root.querySelector('[data-exact-body]');
    if (!framesOf || !exact || !body) return;
    const q = Number(root.querySelector('[data-exact="q"]').value);
    const a0Factor = Number(root.querySelector('[data-exact="a0Factor"]').value);
    const reference = root.querySelector('[data-exact="reference"]')?.value === 'daily' ? 'daily' : 'stable';
    Object.assign(state[tab], { exactQ: q, exactA0: a0Factor, exactReference: reference });
    if (!(q >= Q_RANGE.min && q <= Q_RANGE.max) || !(a0Factor >= A0_FACTOR_RANGE.min && a0Factor <= A0_FACTOR_RANGE.max)) {
      body.innerHTML = `<p class="board-empty">q va de ${Q_RANGE.min} a ${Q_RANGE.max} y el factor de A₀ de ${A0_FACTOR_RANGE.min} a ${A0_FACTOR_RANGE.max}.</p>`;
      return;
    }
    button.disabled = true;
    body.innerHTML = '<p class="hint">Calculando desde las tramas…</p>';
    try {
      const params = recomputeParams(recomputeState(state[tab]));
      const entries = [];
      let skipped = 0;
      for (const w of shown[tab] ?? []) {
        const got = await framesOf(w).catch(() => null);
        if (!got) {
          skipped += 1;
          continue;
        }
        entries.push(...exact([{ workday: w, ...got }], { params, q, a0Factor, reference }));
        await new Promise((resolve) => { setTimeout(resolve, 0); }); // keep the page responsive
      }
      body.innerHTML = exactBody({ entries, skipped, q, a0Factor, reference }, state[tab]);
    } catch (error) {
      body.innerHTML = `<p class="board-empty">No se pudo recalcular: ${error.message}</p>`;
    } finally {
      button.disabled = false;
    }
  }

  async function downloadCalendar(tab) {
    try {
      const workday = (await repository.get(state[tab].workdayId)) ?? shownWorkday(tab);
      download(recoveryCalendar(workday), 'recuperacion-vocal.ics', 'text/calendar;charset=utf-8');
      say('Abrí el archivo descargado para agregar los horarios a tu calendario.');
    } catch (error) {
      say(`No se pudo crear el calendario: ${error.message.includes('no pending') ? 'ya no quedan horarios pendientes.' : error.message}`, 'error');
    }
  }

  for (const [tab, root] of Object.entries(roots)) {
    root.addEventListener('change', (event) => {
      if (event.target.dataset?.param && event.target.tagName === 'SELECT') return void recompute(event);
      const key = event.target.dataset?.filter;
      if (!key) return;
      const { min, max } = event.target;
      const value = event.target.type === 'number'
        ? Math.max(Number(min) || 1, Math.min(Number(max) || 100, Number(event.target.value) || Number(event.target.defaultValue) || 20))
        : event.target.value;
      if (key === 'dose' || key === 'caseThreshold') shared[key] = value;
      else state[tab][key] = value;
      render(tab);
    });
    // Recomputation panel (Analítica): β, α_L and the workday re-render only its body.
    const recompute = (event) => {
      const key = event.target.dataset?.param;
      if (!key) return false;
      state[tab][key] = event.target.value;
      const body = root.querySelector('[data-recompute-body]');
      if (!body || !shown[tab]) return true;
      const values = recomputeState(state[tab]);
      for (const out of root.querySelectorAll('[data-param-out]')) out.textContent = paramText(out.dataset.paramOut, values[out.dataset.paramOut]);
      body.innerHTML = recomputeBody(shown[tab], state[tab]);
      return true;
    };
    // Analítica: the hidden sections stay open (or closed) across re-renders once toggled.
    root.addEventListener('toggle', (event) => {
      if (event.target.matches?.('[data-latest]')) state[tab].latestOpen = event.target.open;
      if (event.target.matches?.('[data-distributions]')) state[tab].distributionsOpen = event.target.open;
      if (event.target.matches?.('[data-variability]')) state[tab].variabilityOpen = event.target.open;
      if (event.target.matches?.('[data-recomputation]')) state[tab].recomputationOpen = event.target.open;
    }, true);
    root.addEventListener('input', (event) => {
      if (recompute(event)) return;
      if (event.target.dataset?.recoveryValue === undefined) return;
      const output = event.target.parentElement.querySelector('output');
      if (output) output.textContent = event.target.value;
    });
    root.addEventListener('click', async (event) => {
      const action = event.target.dataset?.action;
      if (action === 'lab-toggle') {
        state[tab].lab = !state[tab].lab;
        return render(tab);
      }
      if (action === 'recompute-reset') {
        for (const key of Object.keys(state[tab])) if (key.startsWith('recompute:')) delete state[tab][key];
        return render(tab);
      }
      if (action === 'recovery-save') return saveRecovery(tab, root, event.target.dataset.slot);
      if (action === 'recovery-ics') return downloadCalendar(tab);
      if (action === 'exact-recompute') return runExact(tab, root, event.target);
      if (action === 'score-open') {
        const w = shownWorkday(tab);
        return w ? onOpenScore?.(w) : undefined;
      }
      if (action === 'recovery-notify') {
        const permission = await reminders?.enable();
        if (permission === 'denied') say('El navegador bloqueó los avisos. Agregá los horarios al calendario.', 'error');
        return render(tab);
      }
      if (action === 'export-report') {
        const file = reportFile(shown[tab] ?? [], state[tab]);
        return download(file.text, file.name, 'application/json');
      }
      if (action !== 'export-csv') return;
      download(summariesCsv(await workdays()), `jornadas_${source}.csv`, 'text/csv;charset=utf-8');
    });
  }

  bar.querySelector('[data-source]').addEventListener('change', (event) => {
    source = event.target.value;
    units = null;
    render();
  });
  bar.querySelector('[data-units]').addEventListener('change', (event) => {
    units = event.target.value;
    render();
  });
  bar.querySelector('[data-export]').addEventListener('click', async () => {
    const data = await repository.list();
    if (!data.length) return say('No hay jornadas reales guardadas para exportar.', 'error');
    download(exportWorkdays(data), 'jornadas_vd-des.json', 'application/json');
    say(`Exportadas ${data.length} jornadas.`);
  });
  bar.querySelector('[data-import]').addEventListener('change', async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      const r = await importWorkdays(repository, await file.text());
      say(`Importación: ${r.added} nuevas, ${r.skipped} ya existentes${r.invalid.length ? `, ${r.invalid.length} inválidas` : ''}.`, r.invalid.length ? 'error' : 'info');
      render();
    } catch (error) {
      say(`No se pudo importar: ${error.message}`, 'error');
    }
  });
  bar.querySelector('[data-clear]').addEventListener('click', async () => {
    const data = await repository.list();
    if (!data.length) return say('No hay jornadas reales guardadas.');
    // eslint-disable-next-line no-alert
    if (!globalThis.confirm(`¿Borrar las ${data.length} jornadas guardadas en este navegador? No se puede deshacer; exportalas antes si las necesitás.`)) return;
    await repository.clear();
    say('Jornadas borradas de este navegador.');
    render();
  });

  return {
    /** Called when a dashboard tab becomes visible (null for the other tabs). */
    show(tab) {
      visible = tab;
      bar.hidden = tab === null;
      render(tab);
    },
    async save(workday) {
      await repository.save(workday);
      reminders?.refresh();
      if (source === 'real') render();
    },
    refresh: () => render(),
  };
}
