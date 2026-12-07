// General nested dose model (odd/tasks/busqueda-modelo.md, S1). One equation holds the five
// models of the engine (src/math/dose-models.js) as special cases, so choosing a model becomes
// estimating parameters:
//   memory    H = w·H¹ + (1 − w)·H²,  Hⁱₖ = Hⁱₖ₋₁·e^(−βᵢ·Δt) + Φₖ·Δt
//   load      u(H) = c·Hᵖ / (1 + (H/K)ᵖ)
//   response  f(H) = (1 + λ·u)^(1/λ), λ ≥ 0, and f = e^u at λ = 0 (its limit)
// D0: c = 0. D_L: λ = 1, p = 1, K = ∞ (α_L = c). D_P: λ = 1, K = ∞ (c = a/H_refᵖ).
// D_E: λ = 0, p = 1, K = ∞ (α_E = c). D_S: λ = 1, p = 1 (A = c·K, K_H = K). w = 1 is the single
// memory state of the engine. It is exploration: it changes neither the stored doses nor
// MODEL_DK_v1.0.

const LAMBDA_EXP = 1e-9; // below this λ the response is the exponential limit

function check({ c, p, K, lambda }) {
  if (!(Number.isFinite(c) && c >= 0)) throw new RangeError(`c must be a finite number >= 0, got ${c}`);
  if (!(Number.isFinite(p) && p > 0)) throw new RangeError(`p must be a finite number > 0, got ${p}`);
  if (!(K > 0)) throw new RangeError(`K must be > 0 (Infinity for no saturation), got ${K}`);
  if (!(Number.isFinite(lambda) && lambda >= 0)) throw new RangeError(`lambda must be a finite number >= 0, got ${lambda}`);
}

/** u(H) = c·Hᵖ / (1 + (H/K)ᵖ); K = Infinity never saturates. */
function load(h, { c, p, K }) {
  if (c === 0 || h <= 0) return 0;
  const hp = h ** p;
  return K === Infinity ? c * hp : (c * hp) / (1 + (h / K) ** p);
}

/**
 * Response from the load u: (1 + λu)^(1/λ), computed as exp(log1p(λu)/λ) for small λ, which
 * keeps it exact near the exponential limit; e^u at λ = 0 and 1 + u at λ = 1.
 */
function response(u, lambda) {
  if (u === 0) return 1;
  if (lambda === 1) return 1 + u;
  if (lambda < LAMBDA_EXP) return Math.exp(u);
  return lambda < 0.01 ? Math.exp(Math.log1p(lambda * u) / lambda) : (1 + lambda * u) ** (1 / lambda);
}

/** f(H) of the general model with its parameters checked once, for repeated use. */
export function makeGeneralF(params) {
  check(params);
  const { c, p, K, lambda } = params;
  if (c === 0) return () => 1;
  if (p === 1 && K === Infinity) return (h) => response(h > 0 ? c * h : 0, lambda);
  return (h) => response(load(h, params), lambda);
}

/**
 * f(H) of the general model.
 * @param {number} h memory state H, in s
 * @param {{ c: number, p: number, K: number, lambda: number }} params
 */
export function generalF(h, params) {
  return makeGeneralF(params)(h);
}

/**
 * Strength c that anchors the model at f(1/β) = f* (with p = 1 and K = ∞), the same anchor as
 * the engine: under continuous phonation H tends to 1/β. c = β·(f*^λ − 1)/λ, β·ln f* at λ = 0.
 */
export function anchoredStrength({ beta, lambda, fStar }) {
  if (!(beta > 0) || !(fStar >= 1) || !(lambda >= 0)) throw new RangeError('beta > 0, fStar >= 1 and lambda >= 0 are required');
  return lambda < LAMBDA_EXP ? beta * Math.log(fStar) : (beta * (fStar ** lambda - 1)) / lambda;
}

/**
 * Dose of the general model from a per-second series (src/store/second-series.js), second by
 * second as the engine recomputation (src/stats/dose-recompute.js): H at the end of each second.
 * @param {{ phonation: number[], f0I: number[] }} perSecond
 * @param {{ beta1: number, beta2?: number, w?: number, c: number, p: number, K: number, lambda: number }} params
 */
export function generalDose(perSecond, { beta1, beta2 = beta1, w = 1, ...shape }) {
  const f = makeGeneralF(shape);
  if (!(beta1 >= 0) || !(beta2 >= 0)) throw new RangeError('beta1 and beta2 must be >= 0');
  if (!(w >= 0 && w <= 1)) throw new RangeError(`w must be in 0-1, got ${w}`);
  const d1 = Math.exp(-beta1);
  const d2 = Math.exp(-beta2);
  const { phonation, f0I } = perSecond;
  let h1 = 0;
  let h2 = 0;
  let dose = 0;
  for (let k = 0; k < phonation.length; k++) {
    h1 = h1 * d1 + phonation[k];
    if (w < 1) h2 = h2 * d2 + phonation[k];
    const base = phonation[k] * f0I[k];
    if (base === 0) continue;
    const h = w === 1 ? h1 : w * h1 + (1 - w) * h2;
    dose += base * f(h);
  }
  return dose;
}
