// Spec §12 — temporal plot of H_k with provisional load zones (Canvas 2D, no dependencies).
// push() is O(1) and safe to call from the audio message handler; drawing happens
// only inside requestAnimationFrame, and only when new data arrived.

/**
 * Provisional zones as fractions of the steady state under continuous
 * phonation, H_inf = 1 / beta. Not clinical or legal limits (spec §12).
 */
export const PROVISIONAL_ZONES = Object.freeze([
  { id: 'low', label: 'Baja', from: 0, to: 1 / 3 },
  { id: 'moderate', label: 'Moderada', from: 1 / 3, to: 2 / 3 },
  { id: 'high', label: 'Alta', from: 2 / 3, to: 1 },
]);

/** Order of the category tape colours (CSS variables --cat-<id>). */
export const TAPE_CATEGORIES = Object.freeze([
  'fonacion_atribuida',
  'voz_no_atribuida',
  'ruido_descartado',
  'silencio',
  'senal_incierta',
]);

/** H_inf = 1 / beta (Infinity when beta = 0). */
export const steadyStateLoad = (beta) => (beta > 0 ? 1 / beta : Infinity);

/** Zone of an H value given beta; the last zone when H >= H_inf. */
export function zoneFor(h, beta) {
  const ratio = h / steadyStateLoad(beta);
  return PROVISIONAL_ZONES.find((z) => ratio < z.to) ?? PROVISIONAL_ZONES.at(-1);
}

/** Text for a zone: always marked as provisional (spec §12), e.g. «Moderada · provisional». */
export function zoneTag(h, beta) {
  return `${zoneFor(h, beta).label} · provisional`;
}

/**
 * Zone bands visible under the axis top, in H units and clipped to it. `edge` marks a real
 * boundary between zones (drawn dashed), not the axis top a band was clipped to.
 */
export function visibleZoneBands(top, beta) {
  const hInf = steadyStateLoad(beta);
  if (!Number.isFinite(hInf)) return [];
  return PROVISIONAL_ZONES.filter((zone) => zone.from * hInf < top).map((zone) => ({
    id: zone.id,
    label: zone.label,
    from: zone.from * hInf,
    to: Math.min(zone.to * hInf, top),
    edge: zone.to * hInf <= top,
  }));
}

/** Y-axis top: data max with headroom, at least `minTop`, at most H_inf. */
export function axisTop(maxH, beta, minTop = 10) {
  const cap = steadyStateLoad(beta);
  return Math.min(cap, Math.max(minTop, maxH * 1.15));
}

/** Axis top of the minimal chart: the whole possible H (1/β), so the three zones always show. */
export function minimalAxisTop(maxH, beta) {
  const cap = steadyStateLoad(beta);
  return Number.isFinite(cap) ? cap : axisTop(maxH, beta);
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{ beta: number, windowSeconds?: number, capacity?: number, minimal?: boolean }} options
 * `minimal`: the design's chart (Medición): zones and curve only, no axis numbers or category tape;
 * the page puts «hace 2 min» and «ahora» under it. `fit`: the whole series, from its first point to
 * its last (the Resumen's «Carga durante la sesión»), instead of the last `windowSeconds`.
 */
export function createLoadChart(canvas, { beta, windowSeconds = 120, capacity = 16384, minimal = false, fit = false } = {}) {
  const ctx = canvas.getContext('2d');
  const times = new Float64Array(capacity);
  const values = new Float64Array(capacity);
  const categories = new Uint8Array(capacity);
  let head = 0; // next write index
  let size = 0;
  let dirty = true;
  let rafId = null;
  let colors = null;
  let currentBeta = beta;

  const readColors = () => {
    const css = getComputedStyle(canvas);
    const v = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
    return {
      line: v('--chart-line', '#0f6e6a'),
      fill: v('--chart-fill', 'rgba(15,110,106,0.08)'),
      grid: v('--chart-grid', 'rgba(28,27,25,0.08)'),
      text: v('--chart-text', '#6b675f'),
      zoneEdge: v('--chart-zone-edge', '#c9c4ba'),
      font: v('--font-sans', 'system-ui, sans-serif'),
      tape: TAPE_CATEGORIES.map((c, i) => v(`--cat-${c}`, ['#0f6e6a', '#6a4fb3', '#b7791f', '#a8a39a', '#7a8899'][i])),
      zones: { low: v('--zone-low', '#f1eee8'), moderate: v('--zone-moderate', '#e7e1d6'), high: v('--zone-high', '#d9d0c1') },
    };
  };

  function resize() {
    const ratio = globalThis.devicePixelRatio || 1;
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    colors = readColors();
    dirty = true;
  }

  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  observer?.observe(canvas);

  /** @param {string} [category] one of TAPE_CATEGORIES, drawn on the category tape */
  function push(t, h, category) {
    times[head] = t;
    values[head] = h;
    categories[head] = Math.max(0, TAPE_CATEGORIES.indexOf(category));
    head = (head + 1) % capacity;
    size = Math.min(size + 1, capacity);
    dirty = true;
  }

  function reset({ beta: nextBeta } = {}) {
    head = 0;
    size = 0;
    if (nextBeta !== undefined) currentBeta = nextBeta;
    dirty = true;
  }

  const at = (i) => (head - size + i + capacity) % capacity; // i-th oldest sample

  function draw() {
    if (!colors) resize();
    const { width, height } = canvas.getBoundingClientRect();
    const tapeHeight = 8;
    const pad = minimal ? { left: 0, right: 8, top: 1, bottom: 1 } : { left: 44, right: 12, top: 10, bottom: 24 + tapeHeight + 6 };
    const w = Math.max(1, width - pad.left - pad.right);
    const h = Math.max(1, height - pad.top - pad.bottom);
    ctx.clearRect(0, 0, width, height);

    const tEnd = size ? times[at(size - 1)] : 0;
    // Minimal: «ahora» is always the right edge (the page labels it), even in the first two minutes.
    const tStart = fit ? (size ? times[at(0)] : 0) : minimal ? tEnd - windowSeconds : Math.max(0, tEnd - windowSeconds);
    const span = fit ? Math.max(1, tEnd - tStart) : windowSeconds;
    let first = 0;
    while (first < size && times[at(first)] < tStart) first++;
    let maxH = 0;
    for (let i = first; i < size; i++) maxH = Math.max(maxH, values[at(i)]);
    const top = minimal ? minimalAxisTop(maxH, currentBeta) : axisTop(maxH, currentBeta);
    const x = (t) => pad.left + ((t - tStart) / span) * w;
    const y = (v) => pad.top + h - (v / top) * h;

    // Provisional zones: warm bands, a dashed line on each boundary and the zone name
    // (the «provisional» notice goes right below the chart).
    for (const band of visibleZoneBands(top, currentBeta)) {
      ctx.fillStyle = colors.zones[band.id];
      ctx.fillRect(pad.left, y(band.to), w, y(band.from) - y(band.to));
      if (band.edge) {
        ctx.strokeStyle = colors.zoneEdge;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(pad.left, Math.round(y(band.to)) + 0.5);
        ctx.lineTo(pad.left + w, Math.round(y(band.to)) + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = colors.text;
      ctx.font = `${minimal ? 14 : 11}px ${colors.font}`;
      ctx.textAlign = 'left';
      ctx.fillText(band.label, pad.left + (minimal ? 8 : 6), y(band.to) + (minimal ? 18 : 14));
    }

    // Grid and axes labels.
    ctx.strokeStyle = colors.grid;
    ctx.fillStyle = colors.text;
    ctx.lineWidth = 1;
    ctx.font = `11px ${colors.font}`;
    ctx.textAlign = 'right';
    // Only the baseline is ruled: the zone bands already give the vertical reading.
    ctx.beginPath();
    ctx.moveTo(pad.left, Math.round(y(0)) + 0.5);
    ctx.lineTo(pad.left + w, Math.round(y(0)) + 0.5);
    ctx.strokeStyle = colors.zoneEdge;
    ctx.stroke();
    for (let k = 0; k <= 4 && !minimal; k++) {
      const v = (top * k) / 4;
      ctx.fillText(v.toFixed(v < 10 ? 1 : 0), pad.left - 6, y(v) + 4);
    }
    ctx.textAlign = 'center';
    for (let k = 0; k <= 4 && !minimal; k++) {
      const t = tStart + (windowSeconds * k) / 4;
      ctx.fillText(`${Math.round(t)} s`, x(t), height - 6);
    }

    // Category tape: one segment per frame, gaps where the session was paused.
    const tapeY = pad.top + h + 6;
    for (let i = first; i < size && !minimal; i++) {
      const idx = at(i);
      const next = i + 1 < size ? times[at(i + 1)] : times[idx];
      const span = Math.min(next - times[idx], 0.5);
      ctx.fillStyle = colors.tape[categories[idx]];
      ctx.fillRect(x(times[idx]), tapeY, Math.max(1, x(times[idx] + span) - x(times[idx])), tapeHeight);
    }

    // H_k curve.
    if (size - first >= 2) {
      ctx.beginPath();
      ctx.moveTo(x(times[at(first)]), y(values[at(first)]));
      for (let i = first + 1; i < size; i++) ctx.lineTo(x(times[at(i)]), y(values[at(i)]));
      ctx.strokeStyle = colors.line;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.lineTo(x(times[at(size - 1)]), y(0));
      ctx.lineTo(x(times[at(first)]), y(0));
      ctx.closePath();
      ctx.fillStyle = colors.fill;
      ctx.fill();
      // The latest value, as a dot with a light ring.
      ctx.beginPath();
      ctx.arc(x(times[at(size - 1)]), y(values[at(size - 1)]), 4, 0, 2 * Math.PI);
      ctx.fillStyle = colors.line;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.fill();
      ctx.stroke();
    }
  }

  function frame() {
    if (dirty) {
      dirty = false;
      draw();
    }
    rafId = requestAnimationFrame(frame);
  }

  return {
    push,
    reset,
    start() {
      if (rafId === null) rafId = requestAnimationFrame(frame);
    },
    stop() {
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
    },
    destroy() {
      this.stop();
      observer?.disconnect();
    },
    get size() { return size; },
  };
}
