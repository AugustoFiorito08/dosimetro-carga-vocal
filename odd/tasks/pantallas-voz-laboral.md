# Screens for occupational voice dosimetry (simplicity and usability)

Objective: turn the teacher dosimeter into an occupational voice dosimeter: simple, intuitive screens on the phone («Celular») and the computer («Computadora»), with Campo and Laboratorio, the job activity, and a work plan (start, end and typed pauses) adjusted live.
Branch: feat/pantallas-voz-laboral, then one branch per stage · Delivery: one PR per stage, merged in order (the user merges each one) · Test runner: `npm test` (node --test).

## Specs

- **S1 · Naming.** «Vista docente debería dejar de llamarse docente, porque mi intensión es medir cualquier tipo de trabajo que use la voz para su desarrollo de trabajo diario». Decision (2026-12-08): «Celular / Computadora»: «Vista docente» → «Celular», «Vista técnica» → «Computadora»; the person is «Participante» with her code; «Escuela» → «Lugar de trabajo», «Aula» → «Sector». Internal codes and database roles stay.
- **S2 · Campo and Laboratorio.** «vamos a tener uno que es Laboratorio y otro para Campo (donde voy a medir dosimetrias de voz en distintas actividades)». Both modes from the phone as well.
- **S3 · Job activity (Campo).** Decision: «Lista cerrada + Otra»: docente de inicial, primaria, secundaria, universitaria, atención telefónica / call center, ventas y atención al público, locución y medios, canto, salud, otra (with a word).
- **S4 · Work plan.** «Para determinar la dosis lo que si deben tener todas es horario inicio trabajo, horario fin y pausas (recreos, refrigerio, aseo, necesidades fisiológicas, desayuno, almuerzo, merienda, cena, otros) porque este es uno de los principales requisitos para obtener la dosis laboral». Decision: «Plan antes y ajuste en vivo»: before starting, start, end and planned pauses with their type, remembered for the next day; during the measurement «Estoy en pausa» (with its type) and «Vuelvo al trabajo» for unplanned pauses.
- **S5 · Dose in pauses.** Decision: «Cuenta todo»: the occupational dose sums every voice from the start to the end of work, pauses included; pauses describe the workday and show on the score.
- **S6 · Simplicity.** «mejoremos todas las pantallas, deben ser muy intuitivas y fáciles de navegar».

## Tasks

| ID | Specs | Route | Status | Commit |
|---|---|---|---|---|
| T1 | S1 | inline | done (naming test; browser: Celular at 375 px) | see commit |
| T2 | S2, S3 | inline | pending | |
| T3 | S4, S5 | inline | pending | |
| T4 | S6 | inline | pending | |

Route evidence: sequential stages on shared files (index.html, teacher-app.js, dashboard.js); no parallel or context reason for a writer.

## Log

- **L1** (2026-12-08, user): «vamos a mejorar las pantallas Vista tecnica (pc/notebook) y Vista docente (celular). Lo que necesito lograr es simplicidad y usabilidad. El dosimetro es usando el celular, entonces Vista docente debería dejar de llamarse docente, porque mi intensión es medir cualquier tipo de trabajo que use la voz para su desarrollo de trabajo diario. Entonces, lo que si debemos tener es en cuenta, que vamos a tener uno que es Laboratorio y otro para Campo (donde voy a medir dosimetrias de voz en distintas actividades). Para determinar la dosis lo que si deben tener todas es horario inicio trabajo, horario fin y pausas (recreos, refrigerio, aseo, necesidades fisiológicas, desayuno, almuerzo, merienda, cena, otros) porque este es uno de los principales requisitos para obtener la dosis laboral. Bueno, mejoremos todas las pantallas, deben ser muy intuitivas y fáciles de navegar.»
- **L2** (2026-12-08, user answers): pauses «Cuenta todo»; recording «Plan antes y ajuste en vivo (Recomendado)»; activity «Lista cerrada + Otra (Recomendado)»; names «Celular / Computadora (Recomendado)».
