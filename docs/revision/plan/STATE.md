# Current state

## To-do

- [x] FedViews preview (cleanupCheck: flagged blocks with reasons and precise selectors; essentials: title position, price near title incl. labelled price tables) — backend/agent-fed, commit 314413d, tests pass (fed-views 4, cleanup 28)
- [x] cleanup-v1 d: price finder must come from its own text node (found by 16b test); re-measured identical to c. Open: speed (23 s on CDC eval-01-p4 in jsdom); browser timing needed before enabling clean-up in the extension
- [x] Clean-up d re-measure: identical to c (AI 85.8 usable / 68.3 clean; local 64.2 / 52.5; 0 broken)
- [x] Dry run of 6 dev sites both arms on ld (no key): 36 rows ok, fed preview carries cleanupCheck (job folder workspace/revision/ld-pack-m16b)
- [x] Method diagnosis for the owner (journal entry 6): why the agent struggles; more vs different information
- [x] Layout arm (owner chose D then "a"): lab Qwen layout maps of 12 induction pages; LayoutViews + arm 'layout' (backend/agent-fed/layout-views.cjs, fed-run.cjs); 11 tests pass; matching checked on the lab (out-lcheck*); dry run clean
- [x] Layout trial on 6 dev sites: 29 requests $0.045, all accepted; ledger merged (prefix check, 8,334 lines); scores stage/m16b-P4-layout/ablate.csv; layout usable 16/18 clean 15 clutter .036 vs fed 17/13/.029, ctl 16/11/.047; by eye dev-10 better, dev-09 worse (add-on lists, unseen skip/loading text), dev-08-p4 pass is the reference quirk; journal entry 7 posted
- [x] Owner chose block judging (a)
- [x] Block judging built: judge-views/judge-loop/judge-compile + fed-run arm judge, 30 tests, commit 6978a3a
- [x] Dry run 6 dev sites: 6/6 accepted, 18 rows, <=90 blocks per page, observation 9-27 KB per turn; dev-04 "loses 1 protected block" note was the dry labeller marking the sticky header content (artifact)
- [x] Judge trial 1 on 6 dev sites: 20 requests $0.032 (run 1 hit the dev share after 15; dev cap +25 to 996 to finish the approved ~40; dev-09/dev-11 from run 2); ledger merged 8,396 (prefix checks); results/m16b-judge-dev; scores stage/m16b-P4-judge: usable 13/18, clean 12, mean clutter .016 (lowest; fed .029, layout .036, ctl .047), content .990. Failures: dev-02 x3 'order' (agent excluded the stock line under the price; same line still in the table), dev-08-p4 reference quirk (judge dropped 4 related headlines the reference counts), dev-09-p4 real loss (exclude .pf-24_/.pf-73_ page-builder classes hold the description on p4)
- [x] Fixes (commit after 6978a3a): compiler rejects ids/classes with digits; prompt: stock/availability, variant names, review text are content; 31 tests pass
- [x] Dry run 2 clean (6/6 compile; forum region div.discourse-root instead of #ember6)
- [x] Judge trial 2 (20 requests $0.033; dev-11 reused from trial 1, dev share ran out): results/m16b-judge2-dev, stage/m16b-P4-judge2: usable 14/18, clean 13, clutter .017 (lowest). Book shop + keyboard shop fixed; forum lost the topic title x3 (agent cut off before labelling the heading block); dev-08-p4 reference quirk
- [x] Fix: compiler keeps the page h1 as title when no title label (commit 547784f); 32 tests pass. Journal entry 8 posted (va-journal-2026-12-13-8)
- [x] Owner chose a; forum rerun: usable 17/18, clean 16, clutter .017 (best arm); 16b done; journal 8b
- [x] 16c: eval layout maps (671 slices, 25 repaired); dry run; block judging on 40 eval sites (116 req $0.175, 39/40 rules); usable 88/120 alone, 91 + clean-up vs today's 94 / 103; broken pages explained (journal 9). 16c done: today's agent + clean-up stays best
- [x] Owner 2026-12-14: "Our most gain is from rules. The agent is under untilzies. We need to narrow down focus on improving agent capability" (Decision Log)
- [x] Gap diagnosis (journal 10; stage/diag-gap/causes.txt): 21 of 26 failing pages (9 sites) had the clutter or missing price already in the agent's own preview of its 2 learning pages, in stably named blocks on both pages; gate refused nothing (output mode); 3 sites submitted after one preview. 5 pages not visible to the agent (2 hidden repeated copies, 3 unseen sections/layouts). Upper bound agent alone 115/120. Lever: agent judges its own preview (fed arm targets this); hidden copies -> rule runner (code)
- [x] (Owner r 2026-12-14: 16d added) Proposed milestone 16d (question SENT to the owner 2026-12-14 before compaction): agent capability: agent alone (no clean-up) reaches today's agent + clean-up (103/120 usable) on the 40 sites; levers trialled on the 12 dev sites first. Budget (ledger 2026-12-14): 56 requests overall left but the dev share has 2 left (999/1001); one arm on 12 dev sites ~50-65 requests (past 4-5.3/site) -> needs new owner approval; correct the earlier 'fits in the 56' claim to the owner
- [x] Real dev trial (56 requests, $0.08; fed usable 17/18 clean 13 vs today's 16/18, 11; journal entry 5): ld submit --only dilab-5080 --secret DEEPSEEK_API_KEY workspace/revision/ld/m16b-lab.sh (SPLIT=dev SITES=dev-02,dev-04,dev-08,dev-09,dev-10,dev-11 ARMS=ctl,fed CONC=2); merge ledger (prefix check); score ctl vs fed with score-v2 (dev refs corpus/dev/<site>/<id>/reference.json); by eye; show owner (16b owner check)
- [x] 16d first trial (journal 12): dry runs clean (309619 killed for memory after 4 sites, 309620 the other 3 with --mem 8G); paid run 60 requests $0.094 (ctl 22, read 38); ledger merged (8,995 lines; the ledger comes back in out-read/stage/workspace/revision/ledger.jsonl, not in the pack copy); usable 16/18 vs 16/18, clean 16/16, clutter .060 vs .055; same 2 fails, neither catchable by the reading check (dev-06-p3 the model's reading calls the 35,800-character update history content; dev-07-p4 W3C test annotations nested inside content blocks, p1 one block). Agent submitted with listed surplus on all 6 sites.
- [x] (Owner answered after journal 12: 3 methods x 3 iterations, target 95% pass with clutter < 10%) OWNER CHECK (16d first trial) SENT 2026-12-14: options A fix finer blocks + require surplus removed/justified, dry run, trial read on the 16b dev sites (dev-02,04,08,09,10,11; vs 16b ctl scores) ~45 requests (20 left of the +80, ask +30 req/+$0.05) / B widen read to 40 eval sites (~250 req) / C stop the reading check. No model calls until the owner answers.

- [ ] 16d NINE ATTEMPTS (owner 2026-12-14; pass = base checks + clutter < 0.10; score all 12 dev sites, 36 pages; target >= 35/36; dev-08-p4 fails every arm on content .93 = reference counts 4 related headlines, note not fix). Baseline ctl 28/36 (fails dev-02 x3, dev-09-p3/p5, dev-06-p3, dev-07-p4, dev-08-p4). Methods: M1 XPath Agent reading check (attempt 1 = journal 12 read 16/18 on 6 sites); M2 AutoCrawler multi-candidate synthesis (candidates run on both seeds, keep best vs reading); M3 SCRIBES cross-page reward (rule from one seed scored on the other vs the model's reading). Log: a1 read (journal 12). a2 read2 (commits 17b5140, resubmit-key fix after dry run found double refusal) = nested widget blocks + guideline clutter kinds + submit refused once while surplus/missing: 95 requests $0.18, PASS 32/36 (ctl 28), mean clutter .017 (ctl .053); fails dev-02-p3 clutter .11 (demo banner + 'recently viewed'), dev-08-p4 reference, dev-09-p3/p5 content .91 order .75 (agent excluded numbered page-builder slots pf-24_/pf-73_/convx__section-10 that hold the description on p3/p5). Scores stage/m16d-out-read2-P4-read2; pipeline workspace/revision/ld/m16d-after.sh; report stage/m16d-pass.py. a3 synth (method 2, AutoCrawler: candidates scored on both seeds, step-back exclude repair; fragile numbered excludes refused once and stripped; commit after 3776dbf) dry clean; paid 96 requests $0.18: PASS 31/36, clutter .023 (fails dev-02-p3 .11, dev-06-p3 .11, dev-08-p4 ref, dev-09-p3/p5 content .93/.94 order .75: '.convx__addons-panel' wraps the specs on p3/p5, invisible on the seeds). Offline (no model calls): use-time exclude guard backend/agent-fed/use-guard.cjs (drop an exclude on a page when it removes > max(3x its seed footprint, 300) substantive prose chars) reapplied to saved ctl/read2/synth rules (ld 309668 after 2 failed submits; inputs ld-pack-m16b/guard-in since out-* is not uploaded; pages loaded as PageRegistry with styles stripped): RULED OUT, worse everywhere: ctl 28->28, read2 32->31, synth 31->30. It drops good excludes (W3C test blocks: 1,400 on p4 vs a few on the seeds; GOV.UK metadata) and misses dev-09's add-ons panel. Clutter volume varies per page as much as content. Scores stage/m16d-guard-P4-*. NEXT attempt 4 (method 2 iteration 2, AutoCrawler top-down to the most specific node): 'tighten' step in synth: replace each agent exclude by the narrowest stable selectors of the reading's clutter blocks it covers on the seeds (keep when score not lower), so a panel that wraps add-ons on p1/p2 and specs on p3/p5 is not excluded whole; plus look at dev-02-p3 (demo banner + 'recently viewed' heading kept, clutter .11). Attempts used 3 of 9 (a1 read, a2 read2, a3 synth). Spent this shift: 60+95+96 = 251 requests, ~$0.46 (ledger 9,568 lines, paidRequests 2,552, $3.09 of $4.42). Best so far read2 32/36 (89%). Realistic ceiling 35/36 because dev-08-p4 is a reference quirk: tell the owner at the end.

## Where the work is

Branch main. Code backend/agent-fed/{fed-views,fed-loop,fed-run,layout-views}.cjs; layout maps workspace/revision/analysis/2026-12-13-layout/out (qwen_layout.py, fix_tiles.py, mark_blank.py, draw_check.py); lab check workspace/revision/ld/layout-check.{cjs,sh}; lab script workspace/revision/ld/m16b-lab.sh; clean-up stage workspace/revision/analysis/2026-12-12-clutter/stage. Progress: REVISION-PROGRESS.md START HERE line (M16 DONE and later segments).

- [x] Research (journal 11): published loop = rule checked against the model's own first reading (XPath Agent, AutoCrawler). Proposed arm 'reading check' (~6 req/site); awaiting owner on 16d + trial

- [x] Reading-check arm built (Codex job 660ee62f, ~3.1M input tokens mostly cached, 20k output; reviewed; stray labels skip only that entry): backend/agent-fed/read-views.cjs, fed-loop prepare hook, fed-run arm read + DryRead; 39 tests pass; commit 6ac274b. The reading prompt also shows the clean-up's flag as a hint (disclose: partial overlap with the fed arm)


## Running

None. Check: `ld jobs | grep m16d`

## Open questions for the user

- 16d APPROVED (owner r 2026-12-14) with the reading-check trial and +80 requests / $0.15.
- 6-vs-12 dev-site scope and the Purpose text change still open (not blocking).
- M17 live capture behind separate approval.

## Results this shift (6)

- Diagnosis posted (journal 6). Layout maps: 224 slices, 11 s each; faults found and fixed: unreadable replies (format, loops), 16,384 px screenshot wrap, invented text on blank slices, matching errors (breadcrumb/title, hidden copies, cut quotes, reading order). Matched 60-100% of real blocks per page.
- Layout trial (journal 7): layout clean 15/18 vs fed 13 vs today's 11, usable 16 vs 17 vs 16; layout did not change the agent's strategy (big container minus excludes); budget 215 of 300 left, $2.39 of $4.27. Results workspace/revision/results/m16b-layout-dev; diff helper stage/m16b-diff2.py, report stage/m16b-report3.py.

## Results shift 5

- Dry run and real 16b trial ran from the packed job folder workspace/revision/ld-pack-m16b (own .ldignore; ld submit --only dilab-5080 --reason ... --secret DEEPSEEK_API_KEY; outputs out-dry/, out-dev/; pull may need a second ld pull). Four-arm report: workspace/revision/analysis/2026-12-12-clutter/m16b/report.txt (ctl, ctl+clean-up, fed, fed+clean-up), journal entry 5.
- Scope: 6 of the registered 12 development sites (budget); owner has not accepted the narrower scope.
- Input size (owner asked): pooled ratio of first message to raw HTML of the two induction pages about 2% (not per site); fed arm adds ~1,700 instruction characters and 400-8,500 characters per preview, ~1.5x total input per site.

## Proposed (waiting for the owner)

- (Superseded 2026-12-14: block judging done in 16b/16c; 16c fed-agent run replaced by block judging; options now follow the gap diagnosis.) Candidate levers, conditional on the diagnosis: fed agent on eval (dev evidence only), self-check of the rule's own preview, reduced input, stronger model, executor-level hidden-duplicate removal.
- Accept 6-site scope for 16b, or run the other 6 development sites.
- M17 stays behind separate live-capture approval.

## Reporting rules (carry forward)

- Every owner update states goal and milestone status; no job IDs for successful work.
