# Simulation in Supabase (simulación con la base)

Objective: load a simulated study into the real Supabase database (schools, teachers, schedules, workdays with their primary frames, questionnaires, recovery and the Dirección cache), marked with the `SIM-` prefix, so the whole app can be tried as it would run for real, and remove it with one command.
Branch: `feat/simulacion-supabase` (from `feat/horario-semanal`, 1011749) · Delivery: ask-on-risk · Test runner: `npm test` (`node --test`).

## Specs

- **S1** Request (user, 2026-11-29): "los datos simulados, se pueden borrar y volverlos a hacer para que se pueda probar como sería el real funcionamiento?, osea, lo que necesito es una simulación pero utilizandolo con la base de datos. Será posible?"
- **S2** Size (user, 2026-11-29): "Mediana: ~165 MB (Recomendado)": 2 schools × 6 teachers × 2 weeks (10 workdays) = 120 workdays of 4 h. Measured: a simulated 4 h workday stores about 1.36 MB of frames (base64 of gzip).
- **S3** Every simulated code starts with `SIM-` (schools, teachers, classrooms), so it never mixes with real data and one command removes it all; nothing outside `SIM-` is written or deleted.
- **S4** The data take the real paths: each workday is built as the app builds it (frames from `createFrameLog`, doses by replaying the engine, the vd-des-upload/2 contract and its metrics), so Mi jornada, Partitura (with the schedule bar), Dirección and Analítica (including the exact recomputation from the frames) read them like real ones.
- **S5** The loader runs on the user's computer with the Supabase secret key in an environment variable; the key never enters the repository or the conversation. The browser-only "Datos simulados" stay as they are.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S2-S4 | inline | done (5 tests) | see L3 |
| T2 | S3, S4 | inline | done (4 PGlite tests) | see L3 |
| T3 | S1, S3, S5 | inline | done (dry run) | see L3 |
| T4 | S1-S5 | inline | pending | |

- T1 Generator (`src/sim/study-simulation.js`): plan, schedules, frames per workday following the schedule, questionnaires, recovery; deterministic by seed.
- T2 Table rows for the database from each simulated workday; test on PGlite (insert as the service role, Dirección summary, frames back to the same doses).
- T3 Loader script with `--dry-run` and `--borrar`, and `supabase/simulation_cleanup.sql`.
- T4 Dry run, independent verification, commits, user instructions.

## Log

- **L1** (user, 2026-11-29) "los datos simulados, se pueden borrar y volverlos a hacer para que se pueda probar como sería el real funcionamiento?, osea, lo que necesito es una simulación pero utilizandolo con la base de datos. Será posible?"
- **L2** (user, 2026-11-29) "Mediana: ~165 MB (Recomendado)". Free plan limit 500 MB.
- **L3** T1-T3: `src/sim/study-simulation.js` (12 teachers with voice profile and am/pm schedule with two 15-min breaks; frames follow the schedule: talk in class, near silence in breaks, other voices; doses by `replayFrames`; fatigue = pre + 2 + 13·susceptibility·(D0 rate/400) + noise; Borg, dryness, discomfort, recovery R30-NEXT, marked breaks); `src/sim/simulation-rows.js` (rows through `toUploadPayload`, laid out as `submit_workday`/`submit_frames`; asserts SIM- codes); `supabase/simulation_cleanup.sql`; `scripts/simular-en-supabase.mjs` (`--dry-run`, default replaces the previous simulation, `--borrar`; secret key only from the environment, checked with `isSecretKey`, never printed). Dry run of the medium study: 120 workdays, 181.6 MB of frames, mean phonation 41 %, 4 min on this computer; after tuning, 48 of 120 workdays with ΔF ≥ 20 (median ΔF 16). PGlite: inserted as the service role, Dirección summary reads the SIM school, frames give back the cached doses, cleanup removes SIM- only. Suite 661. Risk: items 1 and 2 (service key, deletes rows) -> independent verifier.
