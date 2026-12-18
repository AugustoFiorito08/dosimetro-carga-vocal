// Live waveform of the design («Probá tu perfil», Medición): browser-free. Each bar is the loudest
// frame of a short slice of the latest audio; its height is the level over the noise floor, scaled
// to the loudest bar on screen so a loud voice still shows its syllables.

/** Height of a silent bar, as a fraction of the full height: the wave never disappears. */
export const MIN_BAR = 0.12;
/** Full height is the loudest bar on screen, but at least this many dB over the noise floor. */
const MIN_SPAN_DB = 20;
const DEFAULT_FLOOR_DB = -60;

/**
 * Bar heights in [MIN_BAR, 1] for levels in dBFS; null or NaN levels are silence.
 * @param {(number | null)[]} levels
 * @param {{ floorDb: number | null }} options noise floor in dBFS, or null when unknown
 */
export function waveHeights(levels, { floorDb }) {
  const floor = Number.isFinite(floorDb) ? floorDb : DEFAULT_FLOOR_DB;
  const loudest = Math.max(floor + MIN_SPAN_DB, ...levels.filter(Number.isFinite));
  return levels.map((db) => {
    const over = Number.isFinite(db) ? Math.min(1, Math.max(0, (db - floor) / (loudest - floor))) : 0;
    return MIN_BAR + (1 - MIN_BAR) * over;
  });
}

/**
 * The latest `bars` slices of `framesPerBar` frames. `push` takes each analysed frame once (by its
 * timestamp), so it can be fed from every animation frame; `levels` lists the bars, oldest first.
 */
export function createWaveBuffer({ bars = 29, framesPerBar = 2 } = {}) {
  let slices = [];
  let lastTimestamp = null;
  return {
    push(timestamp, levelDb) {
      if (timestamp === lastTimestamp) return;
      lastTimestamp = timestamp;
      const last = slices.at(-1);
      if (last && last.frames < framesPerBar) {
        last.frames += 1;
        last.level = Math.max(last.level, levelDb);
      } else {
        slices.push({ frames: 1, level: levelDb });
        if (slices.length > bars) slices = slices.slice(-bars);
      }
    },
    levels() {
      return [...Array(bars - slices.length).fill(null), ...slices.map((s) => s.level)];
    },
    clear() {
      slices = [];
      lastTimestamp = null;
    },
  };
}
