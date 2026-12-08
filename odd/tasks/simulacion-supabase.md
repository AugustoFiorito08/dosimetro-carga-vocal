# Simulation in Supabase (simulación con la base)

Objective: load a simulated study into the real Supabase database (schools, teachers, schedules, workdays with their primary frames, questionnaires, recovery and the Dirección cache), marked with the `SIM-` prefix, so the whole app can be tried as it would run for real, and remove it with one command.
Branch: `feat/simulacion-supabase` (from `feat/horario-semanal`, 1011749) · Delivery: ask-on-risk · Test runner: `npm test` (`node --test`).

## Specs

- **S1** Request (user, 2026-11-29): "los datos simulados, se pueden borrar y volverlos a hacer para que se pueda probar como sería el real funcionamiento?, osea, lo que necesito es una simulación pero utilizandolo con la base de datos. Será posible?"
- **S2** Size (user, 2026-11-29): "Mediana: ~165 MB (Recomendado)": 2 schools × 6 teachers × 2 weeks (10 workdays) = 120 workdays of 4 h. Measured: a simulated 4 h workday stores about 1.36 MB of frames (base64 of gzip).
- **S3** Every simulated code starts with `SIM-` (schools, teachers, classrooms), so it never mixes with real data and one command removes it all; nothing outside `SIM-` is written or deleted.
- **S4** The data take the real paths: each workday is built as the app builds it (frames from `createFrameLog`, doses by replaying the engine, the vd-des-upload/2 contract and its metrics), so Mi jornada, Partitura (with the schedule bar), Dirección and Analítica (including the exact recomputation from the frames) read them like real ones.
- **S5** The loader runs on the user's computer with the Supabase secret key in an environment variable; the key never enters the repository or the conversation. The browser-only "Datos simulados" stay as they are.

- **S6** Request (user, 2026-12-08): «arrancamos con la opción 1» — the fatigue of the simulated teachers depends on the memory (how the voice was used, not only how much), so the automatic model search can be seen proposing a model and a cut; one workday per teacher, as the protocol now measures (S2 superseded: 4 schools × 30 teachers × 1 workday of 4 h = 120 workdays, about the same 165 MB). Option 2 (fatigue from D0 only, `--efecto=d0`) is kept for later, to check the search does not invent a winner.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S2-S4 | inline | done (5 tests) | see L3 |
| T2 | S3, S4 | inline | done (4 PGlite tests) | see L3 |
| T3 | S1, S3, S5 | inline | done (dry run) | see L3 |
| T4 | S1-S5 | inline | done (verifier B1 fixed) | see L4 |
| T5 | S6 | inline | done (sim tests; search probes in L5) | see L5 |

- T1 Generator (`src/sim/study-simulation.js`): plan, schedules, frames per workday following the schedule, questionnaires, recovery; deterministic by seed.
- T2 Table rows for the database from each simulated workday; test on PGlite (insert as the service role, Dirección summary, frames back to the same doses).
- T3 Loader script with `--dry-run` and `--borrar`, and `supabase/simulation_cleanup.sql`.
- T4 Dry run, independent verification, commits, user instructions.

## Log

- **L1** (user, 2026-11-29) "los datos simulados, se pueden borrar y volverlos a hacer para que se pueda probar como sería el real funcionamiento?, osea, lo que necesito es una simulación pero utilizandolo con la base de datos. Será posible?"
- **L2** (user, 2026-11-29) "Mediana: ~165 MB (Recomendado)". Free plan limit 500 MB.
- **L3** T1-T3: `src/sim/study-simulation.js` (12 teachers with voice profile and am/pm schedule with two 15-min breaks; frames follow the schedule: talk in class, near silence in breaks, other voices; doses by `replayFrames`; fatigue = pre + 2 + 13·susceptibility·(D0 rate/400) + noise; Borg, dryness, discomfort, recovery R30-NEXT, marked breaks); `src/sim/simulation-rows.js` (rows through `toUploadPayload`, laid out as `submit_workday`/`submit_frames`; asserts SIM- codes); `supabase/simulation_cleanup.sql`; `scripts/simular-en-supabase.mjs` (`--dry-run`, default replaces the previous simulation, `--borrar`; secret key only from the environment, checked with `isSecretKey`, never printed). Dry run of the medium study: 120 workdays, 181.6 MB of frames, mean phonation 41 %, 4 min on this computer; after tuning, 40 of 120 workdays with ΔF ≥ 20 in the full 4 h study (48 in a 0.75 h check; corrected after the verifier). PGlite: inserted as the service role, Dirección summary reads the SIM school, frames give back the cached doses, cleanup removes SIM- only. Suite 661. Risk: items 1 and 2 (service key, deletes rows) -> independent verifier.
- **L4** Independent verifier: S1, S2, S4, S5 pass (no request touches non-SIM rows; the key never printed, also when echoed by the server or thrown by fetch; rows match the schema). S3 blocker B1: `--dry-run --borrar` sent live DELETEs. Fixed: the combination is refused before any request (child-process test with a fetch that fails if called; RED then GREEN), and a public key is refused before any request. Also taken: times generated in America/Argentina/Buenos_Aires whatever the computer's time zone (A2); a reload replaces only workdays, schedules and consents and upserts schools and participants, so the test accounts' roles on SIM- codes survive (only `--borrar` removes them) (A4); the failure message says how to recover (A3); an empty `SUPABASE_SECRET_KEY` falls back to `SUPABASE_SERVICE_ROLE_KEY` (A5). Size is 181.6 MB, about 10 % over the chosen ~165 MB, well under the 500 MB plan.
- **L5** (user, 2026-11-29) First real load: the secret key authenticated, but `DELETE workdays` got 403 42501 "permission denied for table workdays" for `service_role`: recent Supabase projects grant the service role nothing on new tables, and the PGlite tests granted it by default. Fixed: `supabase/schema.sql` grants select, insert, update, delete on the study tables and the sequences to `service_role`; the three PGlite setups now grant defaults only to anon and authenticated, as recent Supabase does (simulation test RED, then GREEN). Nothing had been written. The user must re-run `supabase/schema.sql`, then the loader.
- **L5** (2026-12-08): T5. Plan of 4 schools × 30 teachers, one 4 h workday each, spread over 10 dates; class time alternates phases of more and less talk (own length and contrast per teacher); only the next-morning fatigue; no marked activities. Effect 'memory' (default): the fatigue and the share left the next morning follow the standardised log of a known memory dose per second (β = 1/120 s⁻¹, line, f(1/β) = 5); 'none' (`--efecto=d0`): of D0 per second. Finding: in this population the log memory dose and log D0 correlate 0,98, so with 120 single workdays the automatic search found the memory effect in about 2 of 6 noise draws (once the exact true model) and otherwise kept D0; a more varied population did not help. User decision (2026-12-08): «Cargarla así».
