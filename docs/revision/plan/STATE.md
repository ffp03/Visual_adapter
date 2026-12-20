# Current state

## To-do

- Done items for 16d nine attempts, cross3, self-check tool, recapture, selfcheck5-13, H1/H2 audits and the eval learning-page capture: history/state-done-16d-selfcheck-2026-12-17.md

- [ ] 16d ACTIVE INVESTIGATION: hypotheses H1/H2 (owner 2026-12-16 'validate and make largely true'; targets owner Q2 A 2026-12-17). Neither established.
  - H1 step-one input sufficient: target >= 80% of kept clutter separable with a clean selector. Audit 49% (+13% own block unseen): NOT met. Eval 2026-12-17: [SUPERSEDED 2026-12-19 by the widget probe: eval-26 clutter is on 5/5 learning pages, eval-10 on r1/r2; only eval-11-p3 truly unseen] 5 fail pages had clutter on no learning page; 4 had clutter the reading labelled content.
  - NEXT ACTIONABLE (Q16 A): systematic H2 audit over the saved eval turns: contradictions (Q2 target 0), advice correctness, uptake, outcome.
  - H2 agent reliably uses the self-check: final rules checked 100% (dev 22/22, eval 40/40: met); runs with fix findings left <= 10%: dev replay 2/30 estimate, EVAL 8/40 = 20% (worse, NOT met); content-loss advice >= 80% right: 1 of 4 (NOT met, bounded by reading labels); eval 0 content-loss findings at submit while 6 pages lost content/price. Open: advice correctness, uptake and changes caused by advice across saved eval turns (e.g. FastAPI reveal after a 'hidden-in-region' finding: causation not checked).
  - EVAL 2026-12-17 (owner Q5 A): selfcheck13 alone usable 91/120, pass 87/120 (targets 103/114 not met); $2.40; budget cap $14, $13.30 spent, $0.70 left. Mechanisms and attribution limits: milestones.json 16d evidence; stage/diag-sc13eval/diag.txt.
  - Ruled out (do not re-propose): use-time exclude guard; repetition and sparse-box tie-breakers (signal audit); learning-page output repetition as a self-check signal (30-site dup audit, shift 26); per-site patches.
  - Failure detail traced 2026-12-18 (owner asked): duplicates 9 and content/price 6 (see milestones 16d evidence). New general flaws found: [CORRECTED 2026-12-18 by replay: FastAPI repetition is alternative code versions in closed <details>, present with or without the reveal; not the self-check's advice]; self-check silent on content-labelled blocks outside regions (Adafruit price); de-identification masks prices as '$[phone]' in the agent's input. Order fails (3) not traced.
  - [x] Q10 (owner yes 2026-12-18; ANSWERED and COMPLETE): selfcheck14 built (commit 6beefde); replay 2 sites done (Adafruit finding fires with price; FastAPI unchanged, cause corrected); replay done on all 70 runs (see milestones 16d evidence: fix 2 precise but catches 1 of 7 content/price sites; fix 1 fires only on passing sites and made eval-24 worse). Reported. Q11 A (owner 2026-12-19): fix 1 switched off (repetitionChecks false; tests 182/182).
- [x] Q11 A free work DONE 2026-12-19 (results in milestones 16d evidence 'Q11 A RESULTS'): auto-add diagnostic on Adafruit (price widening only 3/3; greedy version that also adds the gallery 2/3 or 0/3; designed after seeing the site, not adopted, owner check needed); page-type coverage study: NOT supported (template similarity does not separate pass/fail; the missed element is on the learning pages for ~11 of 12 'never-seen' pages; only eval-11-p3 truly unseen). Shift 29's 'never-seen 12' class corrected.
- [x] Title check replay DONE 2026-12-19 (milestones 16d evidence 'TITLE CHECK'): readings label a title on only 40/70 runs; a reading-independent heading check finds eval-12 and eval-38; eval-38 fixable by the rule (3/3), eval-12 blocked by the frozen executor (role=banner). Reported with Q12/Q13.
  - Review 2026-12-19-30 corrections (applied shift 30): (a) Adafruit: the self-check DID list the price table as missing content but never raised it as a fix finding (earlier 'silent' was wrong). (b) Fixability: after FastAPI's 3 pages left the 'fixable' group the certain-fixable estimate is about 4 pages (Adafruit 3 + eval-38 3 found later; Vue general fix untested). (c) Fix 2 distinguishes detection (fires), advice (says add/widen) and repair (agent acts: not shown without a model run). (d) H2: automatic submit checks show invocation only; reliable uptake and effective correction are NOT established. H2 open audit (advice correctness, contradictions, uptake, outcome) stays active; Q2's criteria stay in force; a restated H2 is a proposal only. (e) Exposure: the page-type idea and the title-check refinements were designed on eval failures; any adopted procedure must be validated on dev sites. (f) Target gap: even all levers found so far reach about 93/120 passing; duplicated output (9), reading-mislabelled clutter (4) and 3 order fails remain. (g) dev-09 selection change under fix 1 not scored (fix 1 off). (h) The 70-run replay preceded fix 1 being switched off; fix 2's behaviour is unchanged by that switch (separate finding) but has not been re-replayed in the final configuration.
  - Proposed for GOAL.md (owner yes needed, change-review): 16d done-means budget $10 -> $14 cap; restore Q2's zero-contradictions criterion; note Q11 (fix 1 off).
- [ ] HARD-CODING (owner 2026-12-19, autonomous, up to 5 attempts, free): 5 attempts USED, all EXPLORATORY (A5 chosen on eval results; review 31). Agent rules: A5 guarded prune + widen SIMPLIFIES (selectors 721->671, path-dependent 79->64; one-page share 20%->14% is descriptive only, a poor overfitting measure), no held-out page lost, the only gain eval-36-p5 is a disputed reference-judgement page; adds ~7 hand-written decisions to our code. Our code: NOT reduced (A3 60% credit: no effect). REMAINING: (1) any adoption of A5 needs dev/fresh validation (Q15); (2) our-code items with weight (reading taxonomy, English clean-up vocabulary, segmentation 500 chars/90 blocks, weak-selector vocabulary, price grammar) change the agent's input and need model runs: smallest test = the 10 new tuning sites (~$0.30, needs the owner's OK; not proposed while Q16 is open). Audit detail: attempts.md 2026-12-20; evidence milestones 16d 'HARD-CODING RESULTS' + 'REVIEW 31 NOTES'.
- [x] ANSWERED 2026-12-20: Q15 A (A5 stays an experimental finding); Q17 'only 4' (GOAL.md approach line applied, corrections 1-3 not applied); Q12 A and Q14 A were answers to replaced questions (no approval; Q14 A would contradict Q15 A).
- [ ] Q16 A ACTIVE (owner 2026-12-20, free; results so far in milestones 16d evidence 'Q16 A RESULTS': heading check 0 false alarms on 44 independent dev runs but no positives; H2 contradictions 0, uptake 61%, 20/40 runs submitted a rule whose check the agent never saw; eval-26 clutter flagged only at 'check' because no safe exclude was found (H1 case). NEXT: read diag-out-cueanc/eval-26.txt (is there a clean selector our generator missed?), then eval-10, the 3 order fails (eval-19-p5, eval-24-p3/p5), Vue; then one lever with its cost): (1) heading check validated on saved dev runs NOT used to design it (earlier arms sc5-sc10, cross, c3: stage data-m16d-out-*): false alarms, actionable advice; (2) systematic H2 audit of saved eval turns (contradictions, advice correctness, uptake, outcome); (3) trace eval-10/26/31, the 3 order fails, Vue; then one lever with its cost.
- [ ] Q13 OPEN: owner asked 'how come you are limited by your own rule' (executor frozen since freeze v6, 2026-11-23, for comparability; its banner filter is our own hard-coded rule, Codex risk 6). Explained 2026-12-20; options restated.
- [ ] (superseded by Q10) NEXT (after the owner's Q9): free study on the 22 tuning sites' saved runs: (a) template coverage: does a held-out page whose template features (title placement, price block, list layout, section order) are absent from all 5 learning pages predict its failure, and can the agent's tools see that difference; (b) duplication causes on held-out pages (which element, revealed tabs or widgets absent from learning pages), not learning-page repetition; (c) H2 audit extended to the saved eval turns (advice right? taken? did it change the outcome?). Then one lever with its cost; smallest paid trial = 10 new tuning sites (~$0.30, fits $0.70 but still needs the owner's OK).


## Where the work is
- Finished research, reading-check build, 16e, results of shifts 5-6: history/state-done-2026-12-16-shift24.md

Branch main. Code backend/agent-fed/{fed-views,fed-loop,fed-run,layout-views}.cjs; layout maps workspace/revision/analysis/2026-12-13-layout/out (qwen_layout.py, fix_tiles.py, mark_blank.py, draw_check.py); lab check workspace/revision/ld/layout-check.{cjs,sh}; lab script workspace/revision/ld/m16b-lab.sh; clean-up stage workspace/revision/analysis/2026-12-12-clutter/stage. Progress: REVISION-PROGRESS.md START HERE line (M16 DONE and later segments).

## Running

Nothing running (running.json empty). Owner wait recorded (plan_v1 wait-owner).

## Open questions for the user

- Highest question number used: Q18. OPEN Q18 (Replaces Q13, 2026-12-20: A leave the executor frozen, eval-12 a known limit; B let agent-written selectors reach inside banners/footers (reader keeps its filter), free replay of the 70 saved rules to check nothing else moves before any use; rec B). Q15 A, Q16 A, Q17 "only 4" answered. REPLACED Q14 by Q15 and Q12 by Q16 (review 31: A5 exploratory; heading check needs independent validation; H2 audit restored).
- JOURNAL: entry 22 (shifts 30-31: Q11 A results, title check, hard-coding audit and attempts, review 31 corrections, journal 16 site-name correction) POSTED 2026-12-20 (journal-doc.py append, verified 3475 characters). Next entry: 23.
- 2026-12-18 Q7 and Q9 WITHDRAWN (owner: 'i don't feel your question is approperate'); answered instead: which agent failures are fixable, take on H1/H2. ANSWERED Q10 (yes, done): start free fixes 1 (self-check tests its own advice; last-turn changes checked) and 2 (content outside regions finding; prices not masked as phone numbers), replay on saved runs, no model calls.
- ANSWERED 2026-12-17 Q5 A (eval run done: selfcheck13 alone usable 91/120, pass 87/120, $2.40, ledger $13.30 of $14; see milestones.json 16d evidence) and Q6 A (premise wrong, nothing applied).
- WITHDRAWN Q7 (Replaces Q6): add the GOAL.md 16d done-means bullet above History in PLAN.md Purpose, with the budget phrase updated to the $14 cap (exact text shown in the report) A rec / B leave Purpose (GOAL.md already lists 16d first). Codex reading of the earlier draft: blocking = adds rather than moves; provenance wording. Draft scratchpad q6/.
- REPLACED Q8 by Q9 (review 28: Q8 A repeated the ruled-out learning-page duplication audit; its cost premise was wrong: a 10-site tuning trial ~$0.30 fits the $0.70).
- WITHDRAWN Q9 (Replaces Q8): next for 16d: A free template-coverage + duplication-cause study on the 22 tuning sites and H2 audit on saved eval turns, then one lever with cost (rec) / B close 16d at this result and use agent + clean-up for milestone 17 (needs the owner's acceptance of the missed target and the changed approach) / C pause.
- Correction sent in the report: '$14 under Q3 A' was wrong; cap $13, $10.90 spent.
- Q4 WITHDRAWN (owner 2026-12-17: duplicate of Q3; plans aim at the target, smallest trial first; state cost when over approval; never plan to use up the budget).
- Q3 (2026-12-17): the owner replied 'Q3: A', but Q3 had already been REPLACED by Q4 (its two fixes failed the free test), so that reply is no approval (rule: an answer to a replaced question approves nothing). The last unambiguous cap is $13 (Q1 A), $10.90 spent, $2.10 left; nothing has been spent under the disputed reading. Any spend beyond $13 needs a new question; the 40-site eval (~$2.0) needs its own OK. (Correction per review 2026-12-17-26.)
- ANSWERED Q2 A (2026-12-17): H1/H2 targets accepted (H1 >= 80% kept clutter separable with a clean selector; H2 100% checked, 0 contradictions, <= 10% runs with fix findings left, content-loss advice >= 80% right).
- ANSWERED 2026-12-16 Q1 = A: live capture of 3 extra learning pages per eval site approved; total API budget raised to $13 (owner: 'that doesn't mean you should ... use the API right away'). Runner cap stays 9.90 until a run is needed (then raise within $13, update the fed-views test). Spend $9.75.

- ANSWERED (owner r 2026-12-16, journal 18): 1A self-check tool, 2A live recapture. Earlier pending items (cross3 check sites, block cutting) answered R the same day.
- Journal 16 site-name correction: carried in journal 22 (done).

- 16d APPROVED (owner r 2026-12-14) with the reading-check trial and +80 requests / $0.15.
- 6-vs-12 dev-site scope and the Purpose text change still open (not blocking).
- M17 live capture behind separate approval.

## Proposed (waiting for the owner)

- (Superseded 2026-12-14: block judging done in 16b/16c; 16c fed-agent run replaced by block judging; options now follow the gap diagnosis.) Candidate levers, conditional on the diagnosis: fed agent on eval (dev evidence only), self-check of the rule's own preview, reduced input, stronger model, executor-level hidden-duplicate removal.
- Accept 6-site scope for 16b, or run the other 6 development sites.
- M17 stays behind separate live-capture approval.

## Reporting rules (carry forward)

- Every owner update states goal and milestone status; no job IDs for successful work.

## Paid-run submit line (attempt 6, copy for attempt 7 with cross2/out-cross2)

`cd /home/randy/Dev/Visual_adapter && cmp workspace/revision/ledger.jsonl workspace/revision/ld-pack-m16b/workspace/revision/ledger.jsonl && diff -rq backend/agent-fed workspace/revision/ld-pack-m16b/backend/agent-fed && cd workspace/revision/ld-pack-m16b && S=$(python3 -c "print(','.join(f'dev-{i:02d}' for i in range(1,13)))") && ld submit --name m16d-cross-dev --only dilab-5080 --reason "DeepSeek route" --secret DEEPSEEK_API_KEY --mem 14G --cpus 2 --outputs out-cross --expect 40m -- bash -c "mkdir -p out-cross/run && env STAGE=out-cross SPLIT=dev SITES=$S ARMS=cross OUT=out-cross/run CONC=2 HEAP=11000 bash workspace/revision/ld/m16b-lab.sh"`

