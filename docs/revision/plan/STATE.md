# Current state

## To-do

- [x] FedViews preview (cleanupCheck: flagged blocks with reasons and precise selectors; essentials: title position, price near title incl. labelled price tables) — backend/agent-fed, commit 314413d, tests pass (fed-views 4, cleanup 28)
- [x] cleanup-v1 d: price finder must come from its own text node (found by 16b test) — re-measure running
- [x] Clean-up d re-measure: identical to c (AI 85.8 usable / 68.3 clean; local 64.2 / 52.5; 0 broken)
- [x] Dry run of 6 dev sites both arms on ld (no key): 36 rows ok, fed preview carries cleanupCheck (job folder workspace/revision/ld-pack-m16b)
- [x] Real dev trial (56 requests, $0.08; fed usable 17/18 clean 13 vs today's 16/18, 11; journal entry 5): ld submit --only dilab-5080 --secret DEEPSEEK_API_KEY workspace/revision/ld/m16b-lab.sh (SPLIT=dev SITES=dev-02,dev-04,dev-08,dev-09,dev-10,dev-11 ARMS=ctl,fed CONC=2); merge ledger (prefix check); score ctl vs fed with score-v2 (dev refs corpus/dev/<site>/<id>/reference.json); by eye; show owner (16b owner check)

## Where the work is

Branch main. Code backend/agent-fed/{fed-views,fed-loop,fed-run}.cjs; lab script workspace/revision/ld/m16b-lab.sh; clean-up stage workspace/revision/analysis/2026-12-12-clutter/stage. Progress: REVISION-PROGRESS.md START HERE line (M16 DONE and later segments).

## Running

none

## Open questions for the user

16b owner check: go for 16c (40 evaluation sites, fed agent, ~215 of the 244 approved requests left)?

- [ ] Owner check of the 16b trial; on go: 16c fed agent on the 40 eval sites (~215 requests) from ld-pack-m16b (add corpus/eval + freeze manifest pages), score v6 rules vs + clean-up vs fed (+ clean-up)
