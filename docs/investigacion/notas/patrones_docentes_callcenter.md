# Voicing/silence patterns in teachers and call center workers (vocal dosimetry) and links to vocal fatigue

Access note: PMC/PubMed HTML was behind a browser check and could not be read. Numbers below come from (a) abstracts retrieved via the Europe PMC REST API, (b) the NCVS NIH final progress report R01DC004224 (written by the Titze/Hunter group, summarizing their own papers), and (c) Titze's 2007 Journal of Singing column. Full texts of Titze et al. 2007 (JASA), Hunter & Titze 2009/2010 and Bottalico et al. 2017 were NOT read; figure-level details (full histograms, model equations) are therefore not reported here.

## Q1. Distributions of voicing and silence periods in teachers; phonation % at work vs off work; typical pause lengths

### Takeaway
Teachers voice in very short bursts (most voicing time falls in 0.316–1.0 s episodes; ~1,800 episodes/h at work) separated mostly by short silences (most silence time falls in 3–10 s gaps). Phonation fraction is ~23–30 %/h at work vs ~12–14 % off work, with large between-teacher spread (±11 %).

### Cited Findings
- Titze, Hunter & Švec 2007 (JASA 121:469–478, doi:10.1121/1.2390676): 31 teachers, 2 weeks, all waking hours, NCVS accelerometer dosimeter. Voicing periods binned in half-decades from 0.0316–0.10 s up to 31.6–100 s; silence periods binned similarly up to several hours. — [NCVS final report, p.5](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- Same study: ~1,800 voicing occurrences (onset→offset) per hour at work, ~1,200/h off work. — [NCVS final report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf); [Titze 2007, Journal of Singing column](https://vocology.utah.edu/_resources/documents/vocal_demand_on_teachers_titze.pdf)
- Same study: voicing occupied 23 % of time at work, 13 % off-work hours, 12 % on weekends (Titze's column gives 11 % weekends/evenings → 23 % teaching hours). — [NCVS final report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf); [ASA press release](https://acoustics.org/pressroom/httpdocs/153rd/hunter.html); [Titze 2007 column](https://vocology.utah.edu/_resources/documents/vocal_demand_on_teachers_titze.pdf). Minor 11 vs 12 % discrepancy between sources.
- Same study: greatest accumulation of voicing in 0.316–1.0 s voicing periods; greatest accumulation of silence in 3–10 s silence periods. — [NCVS final report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- Vocal occurrences ranged from 0.03 s to 100 s; up to ~20,000 occurrences/day. — [ASA press release](https://acoustics.org/pressroom/httpdocs/153rd/hunter.html)
- Short silences occur about as often as short voicings, but long silences (10–100 s) occur more often than long voicings. — [Titze 2007 column](https://vocology.utah.edu/_resources/documents/vocal_demand_on_teachers_titze.pdf)
- Hunter & Titze 2010 (JSLHR 53:862–875, doi:10.1044/1092-4388(2009/09-0040)): 57 teachers, 2 weeks each (8,400+ h); occupational (9:00–15:00 weekdays) vs nonoccupational (16:00–22:00, weekends). Occupational voicing per hour > 2× nonoccupational; occupational 30 ± 11 %/h; occupational voice ~1 dB SPL louder and constant through the day; F0 higher and trending upward through the day. — [Europe PMC abstract, PMID 20689046](https://europepmc.org/article/MED/20689046). The NCVS report summarizes this as ~30 % occupational vs 14 % non-occupational, and "33 %, SD ±11 %" (inconsistent with the 30 ± 11 % in the abstract) — [NCVS final report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- Bottalico, Graetzer, Astolfi & Hunter 2017 (J Voice, doi:10.1016/j.jvoice.2016.05.009): 26 Italian primary teachers, 4-h workdays, APM3200; accumulations in 7 bins from 0.03–0.9 s to 3.16–10 s. Time dose (phonation %) 40.6 % in teachers with organic disorders vs 31.9 % (mild/functional) and 32.3 % (healthy). — [Europe PMC, PMID 27316793](https://europepmc.org/article/MED/27316793)
- Bottalico, Astolfi & Hunter 2017 (JASA, doi:10.1121/1.4973312): 22 primary teachers; classrooms with RT > 0.90 s associated with higher voicing accumulations and higher accumulations of silences typical of turn-taking. — [Europe PMC, PMID 28147593](https://europepmc.org/article/MED/28147593)
- Remacle, Morsomme & Finck 2014 (JSLHR, doi:10.1044/2013_JSLHR-S-12-0351): 12 kindergarten + 20 elementary female teachers, 1 workweek, APM; kindergarten teachers had significantly higher cycle and distance dose, both at and outside work; all parameters higher in professional than nonprofessional settings. Numeric values not in abstract. — [Europe PMC, PMID 24129011](https://europepmc.org/article/MED/24129011)

### Inferences
- With ~1,800 episodes/h at ~23–30 % voicing, the mean voicing episode is ~0.5 s and the mean on+off cycle is ~2 s (3600/1800). Any recent-load state with τ ≥ 30 s therefore integrates over ≥15 voicing cycles; both 30 s and 300 s act as smoothed "local voicing fraction" estimators rather than per-utterance trackers.
- Because silence time accumulates most in 3–10 s gaps, a τ = 30 s state would discharge ~10–28 % during a typical 3–10 s gap (1−e^(−t/τ)); a τ = 300 s state only ~1–3 %. The 300 s state mainly responds to minute-scale silences (turn-taking, class transitions), which is closer to Titze's hypothesis (Q3).

### Gaps
- Full histograms (per-bin accumulation values, medians/means of silence durations) from Titze et al. 2007 not retrieved (paywalled/blocked).
- No per-minute or per-5-minute voicing-fraction distributions (variance of local load) found; these would be the most direct evidence for choosing τ.

## Q2. Dosimetry in call center / telemarketing workers: phonation time, pauses, intensity, fatigue

### Takeaway
The only large dosimetry study found (Cantarella et al. 2014, n=92) reports mean phonation time 14.74 % (range 4–31 %) during work, ~half of teachers' occupational voicing, and no correlation of phonation time or work hours with VHI. Within-day fatigue signs (F0 rise, perceived hoarseness, symptoms) are documented, and next-morning recovery is reported, but no voicing/silence period distributions for call center workers were found.

### Cited Findings
- Cantarella et al. 2014 (J Voice, doi:10.1016/j.jvoice.2013.10.002): 92 operators (24–50 y), one working day ambulatory phonation monitoring. Mean PT during work 14.74 % (range 4–31 %); PT work > extrawork, but high-PT subjects stayed high outside work; mean PT 87.5 ± 35.8 min; PT not correlated with age, gender, work hours, symptoms, extraprofessional voice use or VHI; amplitude higher in subjects with longer PT and higher pitch (P<0.001); VHI median 9, not related to work hours. — [Europe PMC, PMID 24321583](https://europepmc.org/article/MED/24321583)
- Lehto, Laaksonen, Vilkman & Alku 2008 (J Voice 22(2):164–177): continuous speech recorded 4 times over one working day with simultaneous symptom questionnaires in customer-service advisors; reported increased perceived hoarseness and F0 rise over the day (via citing sources; full text not read). — [ScienceDirect abstract](https://www.sciencedirect.com/science/article/abs/pii/S0892199706001135)
- Nallamuthu, Rajaram & Boominathan 2025 (J Voice, doi:10.1016/j.jvoice.2025.02.023): 50 Indian operators measured at 3 points during a workday and next day pre-shift; increased F0 and reduced maximum phonation duration over the day; voices deteriorated perceptually from normal toward hoarse/strained; "recovery observed after rest" (next-day pre-shift). No numeric effect sizes in abstract. — [Europe PMC, PMID 40050172](https://europepmc.org/article/MED/40050172)
- Brazilian telemarketing operators (n=55): high post-shift symptom rates — dry throat 64 %, neck pain 33 %, hoarseness 31 %, voice failure 26 %, vocal fatigue 22 % — but no pre/post-shift differences in auditory-perceptual or acoustic measures. — [SciELO, J Soc Bras Fonoaudiol](https://www.scielo.br/j/jsbf/a/rTpbdHWmvhL5TpSQ7rwM3sQ/?lang=en) (values from search snippet; not verified against full text)

### Inferences
- Call center work appears to load the voice less in % phonation (≈15 % vs ≈23–30 % in teachers), likely because listening to the customer imposes turn-taking. Speech at headset distance plausibly requires lower SPL than classroom speech, but no call-center SPL value was retrieved to confirm this.
- "Overload" in operators is therefore unlikely to be sustained phonation without silence; the plausible differences are duration of the shift (continuous calls with short inter-call gaps) and dryness/posture, not the voicing fraction. This is an inference, not measured.

### Gaps
- No call center study reporting distributions of voicing/silence period durations (the Titze-style analysis) was found.
- Hazlett, Jones, Rechenberg dosimetry data not retrieved; Jones et al. 2002 review ([PMC2674438](https://pmc.ncbi.nlm.nih.gov/articles/PMC2674438/)) could not be opened.

## Q3. Dosimetry measures vs subjective vocal fatigue / disorders; short pauses vs longer breaks

### Takeaway
Evidence that short pauses matter is indirect: teachers with organic disorders had more short silence and voicing accumulations and higher time dose (40.6 % vs ~32 %), and the authors conclude that pauses < 3.16 s "may not have an observable effect on recovery". Titze hypothesized significant recovery requires silences "on the order of several minutes" but stated that evidence was yet to be obtained. In call centers, phonation % did not predict VHI.

### Cited Findings
- Bottalico et al. 2017 (J Voice): Group with organic disorders accumulated more silence in 0.1–3.15 s intervals and more voicing in 0.17–3.15 s intervals; conclusion: "periods shorter than 3.16 seconds may not have an observable effect on recovery", while noting prior research suggested rest periods of a few seconds might produce some recovery. — [Europe PMC, PMID 27316793](https://europepmc.org/article/MED/27316793)
- Titze (2007 column): long-duration silences "are precious for teachers"; the authors "believe that significant voice recovery… can take place in silences that are on the order of several minutes long, but much of the evidence is yet to be obtained" (stated as hypothesis); recommends dialogue/turn-taking over monologue. — [Titze 2007 column](https://vocology.utah.edu/_resources/documents/vocal_demand_on_teachers_titze.pdf)
- Titze et al. 2003 dose framework (JSLHR 46:919–932): by analogy to hand-transmitted vibration limits, a safe distance dose ≈ 500 m corresponds to ~17 min of continuous vocalization or ~35 min of continuous reading; "voicing pauses in normal speech and dialogue effectively prolong the safe time dose", but the effect of recovery during pauses was unquantified. — [NCVS final report, p.4](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- NCVS set a "30 % damage-risk criterion" combining loudness, duration and F0, by analogy with hearing damage-risk. — [NCVS final report, Significant results](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- Carroll et al. 2006 (singers, n=7, 2 weeks dosimetry): spikes in vocal load were reflected in harsher subjective ratings the same day and 24–72 h later; ≥48 h of vocal rest before a load improved post-load ratings. — [NCVS final report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- A final NCVS paper (in preparation in 2012) used a "vibration dose exposure and recovery model" with short-term and long-term recovery components (based on dermal wound healing) driven by ~8,400 h of dosimetry to predict perceived fatigue. — [NCVS final report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf). Whether it was published, and its constants, not found.
- Cantarella et al. 2014: phonation time % and work hours not related to VHI in call center operators. — [Europe PMC](https://europepmc.org/article/MED/24321583)

### Inferences
- Bottalico's 3.16 s threshold is a bin edge (the bins stop at 10 s), so the data say only that the 0.1–3.15 s silences are not protective; they cannot discriminate between a 30 s and a 300 s recovery constant.
- Taken together, no dosimetry study directly estimates a seconds-to-minutes recovery constant. Titze's "several minutes" hypothesis is closer to τ ≈ 300 s than to 30 s, but it is a hypothesis, not a measurement.

### Gaps
- No study found that experimentally manipulates pause length (e.g., 30 s vs 5 min breaks) and measures fatigue.
- Gaskill, Lindström/Södersten dosimetry-fatigue papers not retrieved.

## Q4. Recovery during the workday (breaks, lunch) and overnight

### Takeaway
The only quantified recovery trajectory is hours-scale: after 2 h of loud reading, 90 % self-rated recovery within 4–6 h and full recovery at 12–18 h (Hunter & Titze 2009), with an exponential time constant of 3.7 h reported by the same group. Next-morning recovery is also reported in call center operators. No study isolated lunch or recess breaks.

### Cited Findings
- Hunter & Titze 2009 (Ann Otol Rhinol Laryngol 118(6):449–460, doi:10.1177/000348940911800608): 86 adults, 2-h oral reading load, short vocal tasks + perceptual ratings for 2 days; "90% recovery within 4 to 6 hours and full recovery at 12 to 18 hours"; trajectory resembles chronic (not acute) wound healing; likely a fatigue threshold above which healing becomes acute. — [Europe PMC, PMID 19663377](https://europepmc.org/article/MED/19663377)
- Same study per NCVS: measured with IPSV (inability to produce soft voice); "exponential time constant of 3.7 hours". — [NCVS final report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- A review citing this work gives "50 % recovery within 4–6 h and 90 % within 12–18 h" — [search result, uncertain source](https://www.researchgate.net/publication/26725314_Quantifying_Vocal_Fatigue_Recovery_Dynamic_Vocal_Recovery_Trajectories_after_a_Vocal_Loading_Exercise); contradicts the original abstract ("90 % within 4 to 6 hours").
- McCabe & Titze 2002 (AJSLP, 4 teachers, 2-h fatiguing task): fatigue recovery parsed into a neuromuscular component and a lamina propria component, the latter "much slower". — [NCVS final report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf). A pilot of four teachers reportedly showed most recovery within ~2 h with residual recovery over several days (via search snippet; not verified).
- Ten teachers wearing dosimeters rated IPSV ~every 2 h for 14 days (Halpern et al. 2009); IPSV tracked voice change. — [NCVS final report](https://ncvs.org/archive/Final%20Progress%20Report%2020121128-for%20web.pdf)
- Hunter & Titze 2010: nonoccupational voicing (~13–14 %) adds to the occupational load and "may add key insights into recovery patterns"; i.e., evenings are not voice rest. — [Europe PMC](https://europepmc.org/article/MED/20689046)
- Call center operators: recovery observed at next-day pre-shift assessment. — [Europe PMC, PMID 40050172](https://europepmc.org/article/MED/40050172)

### Inferences
- Internal inconsistency: a single exponential with τ = 3.7 h gives only ~66–80 % recovery at 4–6 h and ~90 % at ~8.5 h; "90 % within 4–6 h" fits τ ≈ 1.7–2.6 h. This plus the two-component description (fast neuromuscular, slow lamina propria) suggests a fast component (≲1–2 h) plus a slow one (hours to overnight). Neither component is anywhere near 30 s or 300 s.
- Implication for the model: published tissue-level fatigue recovery is on hour scales (τ ≈ 2–4 h, ~10⁴ s). A "recent-load" state with τ ≈ 30 s or ≈ 300 s cannot represent that tissue fatigue; it can only represent short-term load density (how continuous the current talk is). Between the two, ≈300 s better matches the minute-scale silences Titze hypothesized as restorative and Bottalico's finding that silences < 3.16 s are not protective; τ ≈ 30 s would be largely reset by ordinary 10–100 s gaps and would show the 3–10 s gaps as partially restorative, which the evidence does not support. This remains an inference; no study measures a minutes-scale recovery constant.
- Teacher vs operator "overload": teachers show higher phonation fraction (23–30 %, up to ~40 % in disordered teachers) than operators (mean 14.7 %, max 31 %); the upper tail of operators overlaps typical teachers. A recent-load state would flag classroom monologue more often than call-center dialogue, but operators' long shifts with uniform load would accumulate in the slow (hours) state rather than the fast one.

### Gaps
- No data on lunch/recess effects measured with dosimetry + fatigue ratings.
- The NCVS two-component exposure/recovery model's equations and constants were not located in published form.
