# Task goal

## Goal

Current purpose (owner "R" 2026-12-15, exact text): Make the site-rule agent reliable enough for human testing ('how reliable it is so we can actually have human testing on it', owner 2026-12-12), measured on held-out pages of the 40 evaluation sites and the 30 development sites with the 2026-12-14 pass rule, and on fresh captures (milestone 17). The manuscript revision is kept as history; hosting and user-study logistics are outside scope.

History: answer the AIIPCC69233 reviewers with new evidence and a revised paper (done; owner 2026-12-12: "the publication is done but we are working on the tool for real use"). Owner 2026-12-12: lead, post work in the journal Doc, stop only at a significant roadblock or significant progress. Full goal: PLAN.md, Purpose section.

## Done means

- Current (16d; owner 2026-12-14 target, owner "R" 2026-12-15 scope): the agent alone (no clean-up) on the 40 evaluation sites reaches >= 103/120 usable and >= 114/120 (95%) passing (content >= .95, title present, price present where applicable, items >= .95, order >= .9, clutter < .10; refused-rule fallback pages fail). Levers are tuned on the 22 tuning development sites, confirmed on the 8 check sites; the final 40-site run needs the owner's OK; API spend within the $10 approval.
- Pass rate (scorer v2, usable/clean) and by-eye checks before/after on the same 120 held-out pages, and on pages not used in design (development sites).
- Earlier phase (16b/16c, owner 2026-12-12, done): agent-fed rule generation compared with today's agent and with the clean-up, within 300 DeepSeek requests / $2.
- Durability on fresh captures (milestone 17, owner's OK for live capture).

## Milestones

Registered plan: milestones.json (evidence there). Active: 16d on the grown development set (owner "R" 2026-12-15). Current development baselines (journal 15b): today's agent 59/90 pass, cross2 70/90 (both 18/30 on the 10 new tuning sites). cross3 trial on the 10 new tuning sites: 20/30 pass, 26/30 usable vs cross2 18/30, 24/30. Pending owner decisions (2026-12-16): (1) A cross3 on the 8 check sites / B Python version-note wording trial on the tuning sites first / C stop 16d; (2) reading-input change: smaller first trial on saved examples of nested controls, then tuning sites; three learning pages is a separate decision. 14-16c and 16e done; 16d history: nine-attempt programme on the old 12 dev sites (8 used; cross2 34/36 twice) did not carry to the 40 eval sites (cross2 alone usable 88 / pass 77 vs today alone 94 / 86). 17 (durability on fresh eval captures) todo; live capture needs the owner's separate OK.

## Approaches

### Confirmed
- 2026-12-12 user ("a"): hand-written clean-up only as a switchable safety net; automatic use on every page and offline title/price repair not chosen (moved from Proposed, review 2026-12-15-13).
- 2026-12-14 user: up to 3 literature methods x 3 iterations on the dev sites, target >= 95% of pages pass with clutter < 10% (the 750-request envelope under the existing dollar cap was the agent's translation, not the owner's words).
- 2026-12-15 user ("r"): cross2 on the 40 eval sites, budget 3,487 requests / $4.72; references unchanged (dev-08-p4, dev-12-p3 reported as reading-vs-reference disagreements).
- 2026-12-15 user: grow the dev set to match the eval mix, $10 API budget (16e).
- 2026-12-15 user ("R"): 16e accepted (30 dev sites: 22 tune, 8 check); PLAN.md Purpose set to the reliability text; 16d next: tune on the 22 tuning sites against the observed failure kinds, smallest trial on the 10 new tuning sites first, confirm on the 8 check sites, then the 40 eval sites, within the $10.

- 2026-12-12 user chose "a": the agent decides per site with fed evidence (clean-up flags, title/price checks) while writing rules; hand-written clean-up only as a switchable safety net; DeepSeek up to 300 requests and $2 (PLAN.md Decision Log).

### Ruled out

<!-- Add only rulings approved by the user. Each bullet needs the date, the word "user", and evidence. -->

### Open

<!-- Record directions that can still be considered. -->

### Proposed (waiting for the user)

<!-- Give the date, proposed ruling, evidence from attempts, and the manager's opinion if consulted. -->
- 2026-12-13 16b scope: 6 development sites instead of the registered 12 (budget); owner to accept or ask for the other 6.
- (Retired 2026-12-14: 16c ran block judging by owner 'a'; superseded by the agent-capability direction.) 2026-12-13 Next after 16b: (i) 16c fed agent on 40 evaluation sites, ~215 requests; (ii) reduced-input trial on development sites (main-area outline + flagged blocks, context on request), which the manager favours as it answers the owner's size question; (iii) two instruction fixes on dev-10/dev-11. Evidence: attempts.md shift 5; fed matched today's agent + clean-up at 17/18 usable with two more clean pages.
- 2026-12-13 Exposure note for the 120-page results: the clean-up (M16) was designed on these pages and the feed (16b) was refined while looking at several evaluation sites; report 16c with that disclosed, keep the 6-site trial and fresh captures (M17) as separate evidence.

### Rejected proposals

<!-- Keep the date and the user's reason so the proposal does not recur. -->
