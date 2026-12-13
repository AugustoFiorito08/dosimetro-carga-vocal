# Workday codes: CUIL (server pseudonym), CUIT and CIUO-88

Objective: the person is identified by her CUIL, turned on the server into a keyed pseudonym (HMAC) that is the only thing stored, so dosimetry can be linked later with the periodic medical exams (EMP); the workplace is the CUIT of the contract; the job carries a CIUO-88 code.
Branch: feat/cuil-seudonimo-ciuo (worktree dosimetro-cuil, from origin/main) · Delivery: one PR, the user merges · Test runner: `npm test` (node --test).

## Specs

- **S1 · Names.** «Participante, se va a llamar "CUIL Trabajador". CUIL es un número de once dígitos. Lugar de trabajo se va a llamar "CUIT Contrato", es un número de 11 dígitos. Trabajo se va a llamar "Puesto de trabajo".» Sector is unchanged.
- **S2 · CIUO.** «¿Cuál? se va a llamar CIUO, es un código de 4 dígitos numerico, eso es lo que debe guardar, pero tiene que ser un lista deplegable que cada código tiene asociada su descripción, busca el listado CIUO 88 para obtenerlo […] lo que se guarda es el codigo, la descripción no para no ocupar memoria en la base.» Decision (2026-12-13, answer «A»): the CIUO is asked on every workday, whatever the job.
- **S3 · Pseudonym.** «El cuil lo necesito porque los exámenes medicos periodicos -EMP- […] identifica al trabajador con este número […] necesito que esta dosimetría del trabajador quede luego vinculada con el EMP, porque uno de mis objetivos es hacer la epidemiologia longitudinal.» Decision: «avanza con seudonimo con clave en el servidor». The CUIL is never stored (not in the database, not in the phone); a Supabase Edge Function computes HMAC-SHA256(key, CUIL) with a secret key that lives only on the server; the same CUIL always gives the same code. Linking with the EMP is done by the key custodian with the same function.
- **S4 · Consent.** Linking with the EMP is a new purpose: new consent version stating that the CUIL is asked, not stored, and used to link with the EMP (draft; the team and the ethics committee approve the text).

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1, S3 | inline | done (cuit, pseudonym, seudonimo-function, seudonimo-cuil-script, cuil-link, auth; browser: both views) | commit 1 |
| T2 | S2 | inline | done (work-activity, schema-sql, board-views, naming; browser: 391 options in 10 groups) | commit 2 |
| T3 | S4 | inline | done as draft (consent-store, schema-sql, naming) — text to be approved by the team and the ethics committee | commit 2 |

Route evidence: shared files (index.html, dashboard.js, teacher-app.js) across tasks; no parallel or context reason for a writer.

## Log

- **L1** (2026-12-13, user): «vamos a modificarlos. Participante, se va a llamar "CUIL Trabajador". CUIL es un número de once dígitos. Lugar de trabajo se va a llamar "CUIT Contrato", es un número de 11 dígitos. Trabajo se va a llamar "Puesto de trabajo". ¿Cuál? se va a llamar CIUO, es un código de 4 dígitos numerico, eso es lo que debe guardar, pero tiene que ser un lista deplegable que cada código tiene asociada su descripción, busca el listado CIUO 88 para obtenerlo, asi que vas a tener que tener esta tabla de ciuo, buscala por la web. Pero lo que se guarda es el codigo, la descripción no para no ocupar memoria en la base.»
- **L2** (2026-12-13, user): «si, avanza con seudonimo con clave en el servidor junto con los cambios de nombres y lista ciuo-88»; CIUO question answered «A» (asked always).
- **L3** (2026-12-13) Design: roles are teacher/director/analyst; accounts are created by the study lead with the service role. Edge Function `seudonimo` answers only a signed-in teacher and only when the pseudonym equals her own `participant_id` (no oracle for other CUILs). The study lead computes pseudonyms for new accounts and for the EMP link with `scripts/seudonimo-cuil.mjs` and the same key. Stored formats keep the generic code pattern (pseudonym `T-` + 24 hex, CUIT 11 digits), so no id migration; demo/SIM codes stay valid. `work.ciuo` (4 digits) added to record, sync, upload and the `workdays_work_check`; «otra» no longer needs `other` (old records keep it). CIUO-88 table: 390 unit groups from the ILO Spanish pages (https://webapps.ilo.org/public/spanish/bureau/stat/isco/isco88/).
- **L4** (2026-12-13) Verification: suite 874 tests, 0 failures after updating the pinned CSV header/row and the naming test. Browser (port 8081, worktree): CUIL field asks, counts missing digits, refuses a wrong check digit without calling the server, and asks to sign in when signed out; no CUIL in localStorage; CIUO list 390 codes in 10 groups in both views; phone «Continuar» marks the five fields; with a linked code the summary reads «CUIL vinculado · CUIT … · CIUO 4223». Not verified: the deployed Edge Function (needs `supabase secrets set PSEUDONYM_KEY` and `supabase functions deploy seudonimo` by the user) and re-running schema.sql on the project. Risk: item 2 (auth guard, server secret) and item 3 (consent version, workdays.work CHECK, summary CSV column).
- **L5** (2026-12-13) Independent verifier (sonnet): S1-S4 pass, no blockers; 874/874; no oracle, no CUIL persisted, key only from env, script and function give the same code; old work records keep their label and old rows pass the new CHECK. Advisories kept: CHECK validates the CIUO pattern only (the app checks the list); `work_ciuo` sits between `work_other` and `protocol_mode`, so a positional CSV reader shifts. Probe added: `ciuo: null` refused.
