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

Registered plan: milestones.json (evidence there). Active: 16d, target NOT met on the 40-site eval (2026-12-17, owner Q5 A): selfcheck13 agent alone usable 91/120, pass 87/120 vs 103/114 (today alone 94/86, today + clean-up 103/97, cross2 alone 88/77). Dev best selfcheck12 82/90 (tuning 62/66, check 20/24; check-site exposure disclosed). Q2 A (2026-12-17) hypotheses remain the active investigation: H1 step-one input sufficient (>= 80% of kept clutter separable with a clean selector; audit 49%, NOT met); H2 agent reliably uses the self-check (100% final rules checked: met, 40/40 on eval; <= 10% runs with fix findings left: NOT met, eval 8/40; content-loss advice >= 80% right: NOT met, 1 of 4). Ruled out empirically: use-time exclude guard; repetition and sparse-box tie-breakers; learning-page output repetition as a self-check signal (30-site audit). Budget: cap $14 (owner Q5 A 2026-12-17; earlier caps $13 Q1 A, $10, $4.72, $4.42 are history), $13.30 spent, $0.70 left; the 2026-12-17 'Q3 A' approved nothing (Q3 was replaced). Approaches in force: owner 2026-12-12 rules narrow, agent decides; 2026-12-14 improve agent capability; 2026-12-16 balance data, sufficient input, position review, deterministic self-check tools; 2026-12-17 aim at the target, smallest trial first, state cost over approval, never plan to use up budget. 16b six-vs-twelve scope still open; cross3 stopped at the check sites. 17 (fresh eval captures) needs its own live-capture OK.

## Approaches

### Confirmed
- 2026-12-12 user ("a"): hand-written clean-up only as a switchable safety net; automatic use on every page and offline title/price repair not chosen (moved from Proposed, review 2026-12-15-13).
- 2026-12-14 user: up to 3 literature methods x 3 iterations on the dev sites, target >= 95% of pages pass with clutter < 10% (the 750-request envelope under the existing dollar cap was the agent's translation, not the owner's words).
- 2026-12-15 user ("r"): cross2 on the 40 eval sites, budget 3,487 requests / $4.72; references unchanged (dev-08-p4, dev-12-p3 reported as reading-vs-reference disagreements).
- 2026-12-15 user: grow the dev set to match the eval mix, $10 API budget (16e).
- 2026-12-19 user: audit the hard-coding in our page-filtering and agent-input code and in the agent's rules; up to five autonomous attempts to reduce it, judged by generalisation on held-out pages (PLAN.md Decision Log 2026-12-19, owner's words). Director's reading: no new spend is authorised by these words; the attempts stay free unless a later question approves a paid run.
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
