// Occupational voice dosimetry (odd/tasks/pantallas-voz-laboral.md, S1): the screens are «Celular» and
// «Computadora», the person is «Participante», the school «Lugar de trabajo» and the classroom «Sector».
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
// The consent text is versioned (vd-consent-datos-v3): its words change only with a new version.
const outsideConsent = html.replace(/<section class="sync-consent"[\s\S]*?<\/section>/, '');

describe('names of the screens and fields', () => {
  it('the view buttons say Celular and Computadora', () => {
    assert.match(html, /id="to-teacher">Celular<\/button>/);
    assert.match(html, /id="to-technical">Computadora<\/button>/);
  });

  it('the codes are Participante, Lugar de trabajo and Sector, in both views', () => {
    for (const label of ['Participante<input', 'Lugar de trabajo<input', 'Sector<input']) assert.equal(html.split(label).length - 1, 2, label);
  });

  it('no teacher or school words outside the consent text', () => {
    for (const word of ['Vista docente', 'Vista técnica', 'Docente<input', 'Escuela<input', 'Aula<input', 'de la docente', 'como hablás en clase']) assert.ok(!outsideConsent.includes(word), word);
  });

  it('the computer tabs are in two groups, Medir and Resultados (S6)', () => {
    const bar = html.slice(html.indexOf('role="tablist"'), html.indexOf('</div>', html.indexOf('role="tablist"')));
    assert.ok(bar.indexOf('>Medir<') < bar.indexOf('tab-btn-prep') && bar.indexOf('tab-btn-close') < bar.indexOf('>Resultados<') && bar.indexOf('>Resultados<') < bar.indexOf('tab-btn-score'));
  });

  it('the phone shows the saved data as a summary with «Seguir» and «Cambiar» (S6)', () => {
    assert.match(html, /data-codes-summary[\s\S]*Seguir con estos datos[\s\S]*Cambiar mis datos/);
  });

  it('the effort scale does not ask to rate after every task (removed at the user\'s request)', () => {
    assert.ok(!html.includes('Cada vez que termines una tarea'));
  });
});
