# Workday codes: input rules for CUIL, CUIT, Sector and CIUO

Objective: the workday codes are typed the way people actually have them: CUIL and CUIT as plain digits, the sector as a readable name, and the CIUO found by number or text instead of scrolling a 391-option list.
Branch: feat/codes-input-rules (worktree dosimetro-altas) · Delivery: one PR, the user merges · Test runner: `npm test` (node --test).

> Reconstructed on 2026-12-15 from the implementation: the original request was not recorded, so the specs below describe the behavior and quote no user words. Replace them with the user's exact wording if it turns up.

## Specs

- **S1 · CUIL and CUIT, digits only.** CUIL Trabajador and CUIT Contrato keep only digits, at most 11, while typing or pasting; dashes, spaces and slashes are dropped (`digitsOnly`, `data-digits` fields). Applies to the Celular and Computadora views, the Altas form and the Altas Excel instructions. The fields allow 13 characters so a value pasted with dashes («20-12345678-6») reaches `digitsOnly` whole before it is trimmed to 11.
- **S2 · Sector as a name.** Letters (accents included), digits, «.», «-», «_» and single spaces between words, 1 to 32 characters, e.g. «Box Clientes». Same rule in `validateSector`, the sync JSON schema and the `workdays_classroom_check` constraint in Supabase; old codes such as «2B» still pass. Errors are shown in Spanish.
- **S3 · CIUO search.** A box above the CIUO select: digits find the codes starting with them; words find the descriptions containing all of them, accents and capitals aside. The select keeps the current choice and picks the only match by itself. Only the code is stored.

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1, S2, S3 | inline | done (cuit, workday, workday-sync, schema-sql, ciuo-search) | commit 1 |
| T2 | S1, S2 | inline | done: paste kept whole (maxlength 13) and Spanish sector error | commit 1 |

## Log

- **L1** (2026-12-15): original request not recorded; specs reconstructed from the uncommitted implementation found in this worktree.
- **L2** (2026-12-15, review): pasting «20-12345678-6» into a maxlength=11 field was cut by the browser to «20-12345678» (10 digits) before `digitsOnly` ran; fixed with maxlength 13 and a test over every `data-digits` field. The sector error now reads in Spanish and the save message recognizes it.
