# Current state

## To-do

- [x] FedViews preview (cleanupCheck: flagged blocks with reasons and precise selectors; essentials: title position, price near title incl. labelled price tables) — backend/agent-fed, commit 314413d, tests pass (fed-views 4, cleanup 28)
- [x] cleanup-v1 d: price finder must come from its own text node (found by 16b test) — re-measure running
- [x] Clean-up d re-measure: identical to c (AI 85.8 usable / 68.3 clean; local 64.2 / 52.5; 0 broken)
- [ ] Dry run of 6 dev sites both arms on ld (no key): check rows, no errors, fed prompt payload contains cleanupCheck
- [ ] Real dev trial: ld submit --only dilab-5080 --secret DEEPSEEK_API_KEY workspace/revision/ld/m16b-lab.sh (SPLIT=dev SITES=dev-02,dev-04,dev-08,dev-09,dev-10,dev-11 ARMS=ctl,fed CONC=2); merge ledger (prefix check); score ctl vs fed with score-v2 (dev refs corpus/dev/<site>/<id>/reference.json); by eye; show owner (16b owner check)

## Where the work is

Branch main. Code backend/agent-fed/{fed-views,fed-loop,fed-run}.cjs; lab script workspace/revision/ld/m16b-lab.sh; clean-up stage workspace/revision/analysis/2026-12-12-clutter/stage. Progress: REVISION-PROGRESS.md START HERE line (M16 DONE and later segments).

## Running

- ld m16b-dry (dry run, 6 dev sites, outputs workspace/revision/ld-out-m16b-dry). Check: `ld jobs | grep m16b-dry`

## Open questions for the user

none (16b trial result goes to the owner before the 40-site run).
