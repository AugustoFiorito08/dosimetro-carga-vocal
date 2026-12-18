import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { axisTop, minimalAxisTop, visibleZoneBands, zoneTag } from '../src/ui/load-chart.js';

// beta = 0.01 -> H_inf = 100 s; the zones are thirds of it.
describe('provisional zones on the load chart', () => {
  it('tags every zone as provisional', () => {
    assert.equal(zoneTag(10, 0.01), 'Baja · provisional');
    assert.equal(zoneTag(50, 0.01), 'Moderada · provisional');
    assert.equal(zoneTag(1000, 0.01), 'Alta · provisional');
  });

  it('draws only the bands below the axis top, clipped to it', () => {
    const bands = visibleZoneBands(50, 0.01);
    assert.deepEqual(bands.map((b) => b.id), ['low', 'moderate']);
    assert.equal(bands[0].from, 0);
    assert.ok(Math.abs(bands[0].to - 100 / 3) < 1e-9);
    assert.equal(bands[1].to, 50);
  });

  it('marks the edge between two zones, never the axis top it was clipped to', () => {
    const [low, moderate] = visibleZoneBands(50, 0.01);
    assert.equal(low.edge, true);
    assert.equal(moderate.edge, false);
    const high = visibleZoneBands(100, 0.01).at(-1);
    assert.equal(high.id, 'high');
    assert.equal(high.edge, true);
  });

  it('keeps every visible band labelled', () => {
    for (const band of visibleZoneBands(100, 0.01)) assert.ok(band.label.length > 0);
  });

  it('draws no band when there is no steady state (beta = 0)', () => {
    assert.deepEqual(visibleZoneBands(50, 0), []);
  });
});

describe('minimal chart of the design (Medición, odd/tasks/diseno-claro.md, T5)', () => {
  it('its scale is the whole possible H, so the three zones always show', () => {
    assert.equal(minimalAxisTop(5, 1 / 60), 60);
    assert.equal(minimalAxisTop(59, 1 / 300), 300);
  });

  it('without recovery it falls back to the technical scale', () => {
    assert.equal(minimalAxisTop(42, 0), axisTop(42, 0));
  });
});
