# «Altas»: the study lead creates accounts from the app

Objective: a study lead («responsable») creates worker and director accounts from the computer view, one by one or imported from a pre-formatted Excel workbook (or CSV), and an API format is ready for a future system; the CUIL becomes the pseudonym on the server, as in odd/tasks/cuil-seudonimo-ciuo.md.
Branch: feat/altas-responsable (worktree dosimetro-altas, from origin/main) · Delivery: one PR, the user merges · Test runner: `npm test` (node --test).

## Specs

- **S1 · Altas screen.** «entonces el responsable del estudio, desde la app, donde está?, asi lo hago desde ahi» → «si, y ademas que se pueda importar sea de una API o de un excel preformateado. Esta pantalla altas debe tener la posibilidad de visualizarse en pantalla computadora, no en celular.» A tab «Altas» in the computer view only, visible only to a study lead.
- **S2 · Excel import.** Pre-formatted workbook: the screen offers the template (.xlsx) and imports it (CSV accepted too); each row reports its result.
- **S3 · API.** «todavia no esta definida»: decision (2026-12-13): our own JSON format `vd-altas/1`, accepted by the Edge Function `altas`, documented so a future system can send it; the screen can also import a JSON file in that format.
- **S4 · Security (assumption, from the CUIL design).** New role «responsable» (`lead`), created only from the Supabase console; it creates worker (`teacher`) and director accounts only. The CUIL is never stored or returned; the pseudonym key never leaves the server.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S4 | inline | done (schema-sql: lead role, lead_register, user_id_by_email) | commit 1 |
| T2 | S3, S4 | inline | done (altas-function, edge-single-file) | commit 1 |
| T3 | S2 | delegated (parallel unit: xlsx/CSV reader and writer, disjoint surface) | done (xlsx, csv-import, seudonimo-cuil-script) | commit 2 |
| T4 | S1, S2, S3 | inline | done (auth, altas-panel; browser) | commit 2 |

## Log

- **L1** (2026-12-13, user): «entonces el responsable del estudio, desde la app, donde está?, asi lo hago desde ahi»; then «si, y ademas que se pueda importar sea de una API o de un excel preformateado. Esta pantalla altas debe tener la posibilidad de visualizarse en pantalla computadora, no en celular.»
- **L2** (2026-12-13, user): API «todavia no esta definida».
- **L3** (2026-12-13) Design: `members.role` adds `lead` (no school, no participant). SQL `lead_register` (security definer, service_role only) does the checks and inserts atomically; `user_id_by_email` (service_role only) finds an existing auth user. Edge Function `altas`: the caller must be a lead (her own members rows, read with her token); with the service role it invites each email (Auth admin invite, redirect to the app), computes the pseudonym and calls `lead_register`; at most 200 rows per call; per-row result `created` / `exists` / `error` with a message, never the CUIL. Sector is not an account field (it belongs to each workday).
- **L4** (2026-12-13) Verification: suite 908/908. Browser (port 8082): the «Altas» tab stays hidden when signed out; forced visible, an .xlsx built with writeXlsx (a worker and a director with «dirección») shows 2 rows with the CUIL masked; sending signed out marks both rows «Entrá con tu cuenta de responsable» and clears the preview; no console errors. Not verified: the deployed function (invitation email, service role) and opening the template in Excel/LibreOffice. Known limit: an invitation sent before a refused registration leaves an Auth account without a role. Risk: item 2 (new role with account-creation power, service role in the function) and item 3 (members role CHECK, new API format).
- **L5** (2026-12-13) Independent verifier: S1–S4 pass, no blockers, suite 908/908. Fixed advisories: only RangeError messages (the checks and lead_register's 22023/P0001 refusals) reach the lead, so database internals never do (A1); a JSON import skips rows that are not objects (A3). Regression tests added. Accepted as improvements: parseCsv now strips a BOM and splits `;` CSVs (also in scripts/seudonimo-cuil.mjs) (A2). Open: an invitation before a refused registration leaves an Auth account without a role (A4); the CUIT conflict message names the existing CUIT (A5, intended).
