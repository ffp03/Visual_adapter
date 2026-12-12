# Current state

## To-do

- [x] FedViews preview (cleanupCheck: flagged blocks with reasons and precise selectors; essentials: title position, price near title incl. labelled price tables) — backend/agent-fed, commit 314413d, tests pass (fed-views 4, cleanup 28)
- [x] cleanup-v1 d: price finder must come from its own text node (found by 16b test) — re-measure running
- [ ] Read clean-up d re-measure (stage/confirm-d-P4-*); update journal/evidence if numbers moved
- [ ] Dry run of 6 dev sites both arms on ld (no key): check rows, no errors, fed prompt payload contains cleanupCheck
- [ ] Real dev trial: ld submit --only dilab-5080 --secret DEEPSEEK_API_KEY workspace/revision/ld/m16b-lab.sh (SPLIT=dev SITES=dev-02,dev-04,dev-08,dev-09,dev-10,dev-11 ARMS=ctl,fed CONC=2); merge ledger (prefix check); score ctl vs fed with score-v2 (dev refs corpus/dev/<site>/<id>/reference.json); by eye; show owner (16b owner check)

## Where the work is

Branch main. Code backend/agent-fed/{fed-views,fed-loop,fed-run}.cjs; lab script workspace/revision/ld/m16b-lab.sh; clean-up stage workspace/revision/analysis/2026-12-12-clutter/stage. Progress: REVISION-PROGRESS.md START HERE line (M16 DONE and later segments).

## Running

- ld m16-confirm-d-P4-on / m16-confirm-d-P4-local (clean-up d, none|all). Check: `ld jobs | grep m16-confirm-d`
- ld m16b-dry (dry run, 6 dev sites, outputs workspace/revision/ld-out-m16b-dry). Check: `ld jobs | grep m16b-dry`

## Open questions for the user

none (16b trial result goes to the owner before the 40-site run).
