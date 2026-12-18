/**
 * The load curve of a whole session (Resumen of the design, «Carga durante la sesión»): one point per
 * `step` seconds of measured time, halved when it fills up so a long workday still fits, and the
 * exact peak, checked on every value pushed.
 */
export function createCurveBuffer({ step = 1, maxPoints = 4000 } = {}) {
  let kept = [];
  let every = step;
  let latest = null;
  let peak = null;
  return {
    push(t, h) {
      if (!Number.isFinite(t) || !Number.isFinite(h)) return;
      latest = { t, h };
      if (!peak || h > peak.h) peak = { t, h };
      if (kept.length && t < kept.at(-1).t + every) return;
      kept.push(latest);
      if (kept.length > maxPoints) {
        kept = kept.filter((_, i) => i % 2 === 0);
        every *= 2;
      }
    },
    /** The kept points, oldest first, ending with the latest value. */
    points() {
      return latest && kept.at(-1) !== latest ? [...kept, latest] : [...kept];
    },
    /** The highest value pushed, with its time, or null. */
    peak: () => (peak ? { ...peak } : null),
    clear() {
      kept = [];
      every = step;
      latest = null;
      peak = null;
    },
  };
}
