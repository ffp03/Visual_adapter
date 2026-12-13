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
- [ ] Dry run 6 dev sites (ld m16b-judge-dry, RUNNING): check rows, block lists (out-jdry/run/sites/*/judge-dry-preview.json), sizes of messages
- [ ] Real judge trial 6 dev sites (~30-40 requests; approved): ld submit --only dilab-5080 --reason ... --secret DEEPSEEK_API_KEY -- env STAGE=out-judge SPLIT=dev SITES=... ARMS=judge OUT=out-judge/run LAYOUTS=layouts CONC=2 bash workspace/revision/ld/m16b-lab.sh; merge ledger; score vs ctl/fed/layout; by eye; journal 8; show owner
- [x] Real dev trial (56 requests, $0.08; fed usable 17/18 clean 13 vs today's 16/18, 11; journal entry 5): ld submit --only dilab-5080 --secret DEEPSEEK_API_KEY workspace/revision/ld/m16b-lab.sh (SPLIT=dev SITES=dev-02,dev-04,dev-08,dev-09,dev-10,dev-11 ARMS=ctl,fed CONC=2); merge ledger (prefix check); score ctl vs fed with score-v2 (dev refs corpus/dev/<site>/<id>/reference.json); by eye; show owner (16b owner check)

## Where the work is

Branch main. Code backend/agent-fed/{fed-views,fed-loop,fed-run,layout-views}.cjs; layout maps workspace/revision/analysis/2026-12-13-layout/out (qwen_layout.py, fix_tiles.py, mark_blank.py, draw_check.py); lab check workspace/revision/ld/layout-check.{cjs,sh}; lab script workspace/revision/ld/m16b-lab.sh; clean-up stage workspace/revision/analysis/2026-12-12-clutter/stage. Progress: REVISION-PROGRESS.md START HERE line (M16 DONE and later segments).

## Running

- ld m16b-judge-dry (dry run, no key) from workspace/revision/ld-pack-m16b -> out-jdry/. Check: `cd workspace/revision/ld-pack-m16b && ld wait 309453; ld pull 309453; ld pull 309453; ls out-jdry/run/sites; ld logs 309453 | grep site-done`

## Open questions for the user

Owner directed (2026-12-13): improve the method before expanding; layout first. 6-vs-12 scope and the Purpose text change still open (not blocking).

- [ ] Owner check of the 16b trial; on go: 16c fed agent on the 40 eval sites (~215 requests) from ld-pack-m16b (add corpus/eval + freeze manifest pages), score v6 rules vs + clean-up vs fed (+ clean-up)

## Results this shift (6)

- Diagnosis posted (journal 6). Layout maps: 224 slices, 11 s each; faults found and fixed: unreadable replies (format, loops), 16,384 px screenshot wrap, invented text on blank slices, matching errors (breadcrumb/title, hidden copies, cut quotes, reading order). Matched 60-100% of real blocks per page.
- Layout trial (journal 7): layout clean 15/18 vs fed 13 vs today's 11, usable 16 vs 17 vs 16; layout did not change the agent's strategy (big container minus excludes); budget 215 of 300 left, $2.39 of $4.27. Results workspace/revision/results/m16b-layout-dev; diff helper stage/m16b-diff2.py, report stage/m16b-report3.py.

## Results shift 5

- Dry run and real 16b trial ran from the packed job folder workspace/revision/ld-pack-m16b (own .ldignore; ld submit --only dilab-5080 --reason ... --secret DEEPSEEK_API_KEY; outputs out-dry/, out-dev/; pull may need a second ld pull). Four-arm report: workspace/revision/analysis/2026-12-12-clutter/m16b/report.txt (ctl, ctl+clean-up, fed, fed+clean-up), journal entry 5.
- Scope: 6 of the registered 12 development sites (budget); owner has not accepted the narrower scope.
- Input size (owner asked): pooled ratio of first message to raw HTML of the two induction pages about 2% (not per site); fed arm adds ~1,700 instruction characters and 400-8,500 characters per preview, ~1.5x total input per site.

## Proposed (waiting for the owner)

- Block judging from layout (agent labels layout blocks content/clutter/title/price; code compiles the rule; check on an unseen page), dev trial ~40 requests.
- 16c: fed agent on the 40 evaluation sites (~215 requests, 215 left). Disclose exposure: M16 designed the clean-up on these 120 pages and 16b refined the feed while looking at several evaluation sites; report the 40-site comparison with that exposure; denominators labelled (rule output vs including basic-reader fallback).
- Reduced-input trial (manager favours, answers the owner's size question): on development sites, send only the main-area outline plus flagged blocks, with surrounding context on request; compare to the full outline. Budget conflict: ~60 requests + 16c ~215 exceeds the 244 left.
- Two instruction fixes (keep title region; prefer narrower container) re-tried on dev-10/dev-11 (~12 requests).
- Accept 6-site scope for 16b, or run the other 6 development sites (~56 requests).
- M17 stays behind separate live-capture approval.

## Reporting rules (carry forward)

- Every owner update states goal and milestone status; no job IDs for successful work.
