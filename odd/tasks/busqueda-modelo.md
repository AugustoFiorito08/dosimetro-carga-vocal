# Automatic model and cut search in Analítica

Objective: Analítica searches, by itself, the best dose model of the general nested family and its cut for the functional case, from the workdays with a per-second series, and proposes it without applying it.
Branch: feat/busqueda-modelo · Delivery: single PR (ask-on-risk) · Test runner: `npm test` (node --test).

## Specs

- **S1 · General nested model.** One equation holds the five models: two-state memory `H = w·H¹ + (1 − w)·H²` with `H¹ₖ = H¹ₖ₋₁·e^(−β₁·Δt) + Φₖ·Δt` and `H²ₖ = H²ₖ₋₁·e^(−β₂·Δt) + Φₖ·Δt`; load `u(H) = c·Hᵖ / (1 + (H/K)ᵖ)`; response `f(H) = (1 + λ·u)^(1/λ)` with λ ≥ 0 and `f = e^u` at λ = 0. The five models come out exactly: D₀ (c = 0), D_L (λ = 1, p = 1, K = ∞, α_L = c), D_P (λ = 1, K = ∞, c = a/H_refᵖ), D_E (λ = 0, p = 1, K = ∞, α_E = c), D_S (λ = 1, p = 1, A = cK, K_H = K); w = 1 is today's single state. Computed with `exp(log1p(λ·u)/λ)`. It does not change the stored doses nor MODEL_DK_v1.0.
- **S2 · Search.** From the workdays in view with a per-second series and a known functional case (CASE_FUNC_v0.1 at the threshold on screen): a grid of β, λ and the strength of the memory (p = 1, K = ∞, w = 1 at this stage), plus D₀; for each, the dose of each workday and a logistic regression of the case on the dose. The user's words: «Validación separando personas: ajusta con unas docentes y evalúa con otras», «Parsimonia: un parámetro extra solo entra si mejora de forma significativa frente al modelo más simple», «Estabilidad: repite el análisis remuestreando personas (bootstrap)».
- **S3 · Cut.** «Con el modelo ganador calcula el corte de Youden y C2, cada uno con su intervalo de confianza.»
- **S4 · Result states.** «Datos insuficientes» (pocos casos o pocas personas, says how many are missing), «Sin diferencia con D₀», «Candidato» (model, parameters, cut, gain over D₀), «Candidato estable» (the same result repeats under resampling).
- **S5 · Automatic and cached.** It runs by itself when Analítica opens, in the background without freezing the page, from the workdays saved in Supabase; with the same data (dataset fingerprint) and threshold it is not recomputed.
- **S6 · Proposes, does not apply.** «la herramienta propone un candidato, pero no lo aplica». Freezing stays a human decision (decision 10): a new model version in the code. The result is labelled exploratory; the confirmatory analysis is done in R or Python from the exported report.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1 | inline | done (11 tests: 5 models exact, anchor, two states) | b25e680 |
| T2 | S2, S3, S4 | inline | done (8 tests: finds memory, no-gain, insufficient, curved gate, order, progress, shared doses) | 5fbc98c |
| T3 | S5, S6 | inline | done (7 view tests; browser: 180 simulated workdays in 3,8 s, page responsive) | 0cc138b |
| T4 | S1-S6 docs | inline | done (§11.6 bis, §12.5, changelog) | 0271bb3 |

Route evidence: one understood feature, sequential units that depend on each other (T2 needs T1, T3 needs T2); no parallel or context reason for a writer.

## Log

- **L1** (2026-12-07, user): «bueno, entonces vamos a mejorar la app con esto ultimo que me explicaste»
- **L2** (2026-12-07): design. Grid β ∈ {1/30, 1/60, 1/120, 1/300, 1/600, 1/1200, 1/1800, 1/3600} s⁻¹, λ ∈ {1, 0.5, 0}, memory strength by the anchor f(1/β) = f* with f* ∈ {1.25, 1.5, 2, 3, 5}, so c = β·(f*^λ − 1)/λ (β·ln f* at λ = 0). Score: out-of-fold log-loss with 5 folds by person. Parsimony: the simplest model within one standard error of the best (D₀ < λ = 1 < λ ≠ 1). Gain over D₀: person-bootstrap CI of the log-loss difference. Stability: share of person-bootstrap resamples choosing the same model (stable from 70 %). Enough data: at least 10 persons and 20 cases and controls; λ ≠ 1 only from 30 cases (10 per parameter).
- **L3** (2026-12-07): T1-T4 done. Full suite 771/771. Browser: 180 simulated workdays (1 h each) searched in 3,8 s with the page responsive; status «Candidato estable». Not verified: the live wiring in the signed-in analyst view (needs an analyst account). Shared voiced states per β cut the search time from about 17 s to 7,5 s in the tests. Risk: none (exploratory; stored doses, MODEL_DK_v1.0 and database untouched).
