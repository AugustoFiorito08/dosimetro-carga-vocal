import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { SEQUENTIAL, barChart, compact, heatmapTable, histogramChart, proportionChart, rocChart, scatterChart, ticks } from '../src/ui/boards/charts.js';
import { linearRegression } from '../src/stats/inference.js';

describe('chart helpers', () => {
  it('ticks are round numbers covering the range', () => {
    assert.deepEqual(ticks(0, 100), [0, 25, 50, 75, 100]);
    assert.deepEqual(ticks(0, 1, 5), [0, 0.2, 0.4, 0.6, 0.8, 1]);
  });

  it('the last tick never falls below the maximum, so marks stay inside the plot', () => {
    assert.deepEqual(ticks(0, 386), [0, 100, 200, 300, 400]);
    assert.ok(ticks(0, 143_700).at(-1) >= 143_700);
    assert.ok(ticks(-21, 63)[0] <= -21);
  });

  it('compact formats with Argentine decimals and k / M suffixes', () => {
    assert.equal(compact(3_200_000), '3,2 M');
    assert.equal(compact(12_400), '12,4 k');
    assert.equal(compact(950), '950');
    assert.equal(compact(NaN), '—');
  });

  it('every bar carries a tooltip and labels are escaped', () => {
    const svg = barChart({ labels: ['Oct', '<b>'], series: [{ name: 'Jornadas', values: [3, 5], color: 'red' }] });
    assert.equal((svg.match(/<title>/g) ?? []).length, 2);
    assert.ok(svg.includes('&lt;b&gt;') && !svg.includes('<b>'));
  });

  it('empty histogram says so instead of drawing nothing', () => {
    assert.match(histogramChart({ edges: [], counts: [], color: 'red' }), /Sin datos/);
  });

  it('scatter draws the OLS band when a fit is given; ROC draws the chance line', () => {
    const fit = linearRegression([1, 2, 3, 4, 5], [2, 4, 5, 4, 5]);
    assert.match(scatterChart({ points: [[1, 2], [2, 4]], fit, color: 'red' }), /class="band"/);
    const share = proportionChart({ points: [{ x: 10, y: 0.25, lo: 0.1, hi: 0.5, size: 4 }, { x: 40, y: 0.75, lo: 0.4, hi: 0.9, size: 9 }], xLabel: 'D0' });
    assert.equal((share.match(/<circle /g) ?? []).length, 2);
    assert.match(share, />100 %</, 'the axis goes to 100 %');
    assert.ok(!/NaN/.test(share));
    assert.ok(!/<circle /.test(proportionChart({ points: [] })), 'no data, no points');
    const curve = proportionChart({ points: [{ x: 10, y: 0.2, size: 5 }], fit: { band: (v) => ({ fit: v / 100, lo: v / 200, hi: Math.min(1, v / 50) }) }, xLabel: 'D0' });
    assert.match(curve, /class="band"/, 'the 95 % band of the fitted curve');
    assert.match(curve, /class="fit"/);
    assert.ok(!/d="M"/.test(rocChart({ curves: [{ name: 'D0', points: [], color: 'red' }] })), 'an empty curve draws no path');
    const negative = scatterChart({ points: [[-2, 1], [3, -1]], color: 'red' });
    assert.ok(!/NaN/.test(negative));
    const cx = [...negative.matchAll(/<circle cx="([-\d.]+)"/g)].map((m) => Number(m[1]));
    assert.ok(cx.every((v) => v >= 46), `points with negative x stay inside the plot: ${cx}`);
    assert.match(rocChart({ curves: [{ name: 'D0', points: [{ fpr: 0, tpr: 0 }, { fpr: 1, tpr: 1 }], color: 'red' }] }), /class="chance"/);
  });

  it('heat map shows the value in each cell, a dash for empty ones, on a one-hue ramp', () => {
    const html = heatmapTable({ rows: ['1A'], cols: ['Lun', 'Mar'], cells: [[100, null]], caption: 'Carga' });
    assert.match(html, />100</);
    assert.match(html, /class="empty">—/);
    assert.equal(SEQUENTIAL.length, 11);
  });
});
