// The phone view (Celular) has no Partitura: no tab, no button, no screen. The computer view keeps
// its «Partitura vocal» tab.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
const dashboard = readFileSync(new URL('../src/ui/dashboard.js', import.meta.url), 'utf8');
const styles = readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
const phone = html.slice(html.indexOf('class="teacher"'), html.indexOf('<main class="layout">'));

describe('no Partitura on the phone', () => {
  it('the phone view has no Partitura tab, button or screen', () => {
    assert.ok(phone.length > 0, 'phone markup found');
    for (const gone of ['data-tab="score"', 'data-go="score"', 'data-screen="score"', 'data-slot="score"', 'Partitura de tu voz', 'Ver la partitura']) {
      assert.ok(!phone.includes(gone), gone);
    }
  });

  it('the computer view keeps its Partitura tab, which the phone no longer borrows', () => {
    assert.ok(html.includes('id="tab-btn-score"'));
    assert.ok(html.includes('Partitura dosimétrica vocal'));
    assert.ok(!/adopt: \{[^}]*score: \$\('tab-score'\)/.test(dashboard));
  });

  it('Mi jornada on the phone hides «Ver partitura»', () => {
    assert.match(styles, /body\[data-view='teacher'\] \[data-action="score-open"\] \{ display: none; \}/);
  });
});
