# Task goal

## Goal

Answer the AIIPCC69233 reviewers with new evidence and a revised paper (done; owner 2026-12-12: "the publication is done but we are working on the tool for real use"). Current work, owner 2026-12-12: make the rule algorithm reliable enough for human testing ("how reliable it is so we can actually have human testing on it"); lead, post work in the journal Doc, stop only at a significant roadblock or significant progress. Full goal: PLAN.md, Purpose section.

## Done means

- Pass rate (scorer v2, usable/clean) and by-eye checks before/after on the same 120 held-out pages, and on pages not used in design (development sites).
- Agent-fed rule generation compared with today's agent and with the clean-up (milestones 16b, 16c), within 300 DeepSeek requests / $2.
- Durability on fresh captures (milestone 17, owner's OK for live capture).

## Milestones

Registered plan: milestones.json (evidence there). 14-16c done (16b on 6 of the 12 dev sites, scope open; 16c ran block judging, not the fed agent: 88/120 usable alone vs today's agent 94, 91 vs 103 with clean-up). 17 (durability, live capture needs owner OK) todo. Owner 2026-12-14: "We need to narrow down focus on improving agent capability"; proposed 16d (agent alone reaches 103/120 usable) asked 2026-12-14, no answer yet. Active now: offline gap diagnosis (no model calls).

## Approaches

### Confirmed

- 2026-12-12 user chose "a": the agent decides per site with fed evidence (clean-up flags, title/price checks) while writing rules; hand-written clean-up only as a switchable safety net; DeepSeek up to 300 requests and $2 (PLAN.md Decision Log).

### Ruled out

<!-- Add only rulings approved by the user. Each bullet needs the date, the word "user", and evidence. -->

### Open

<!-- Record directions that can still be considered. -->

### Proposed (waiting for the user)

<!-- Give the date, proposed ruling, evidence from attempts, and the manager's opinion if consulted. -->
- 2026-12-13 Goal text: make tool reliability the current Purpose in PLAN.md (manuscript scope kept as history; hosting and study logistics outside scope: owner "how reliable it is so we can actually have human testing on it"). Needs the owner's yes to the exact text.
- 2026-12-13 Clean-up role: hand-written clean-up only as a switchable safety net (owner's "a", 2026-12-12); automatic use on every page and offline title/price repair not chosen.
- 2026-12-13 16b scope: 6 development sites instead of the registered 12 (budget); owner to accept or ask for the other 6.
- (Retired 2026-12-14: 16c ran block judging by owner 'a'; superseded by the agent-capability direction.) 2026-12-13 Next after 16b: (i) 16c fed agent on 40 evaluation sites, ~215 requests; (ii) reduced-input trial on development sites (main-area outline + flagged blocks, context on request), which the manager favours as it answers the owner's size question; (iii) two instruction fixes on dev-10/dev-11. Evidence: attempts.md shift 5; fed matched today's agent + clean-up at 17/18 usable with two more clean pages.
- 2026-12-13 Exposure note for the 120-page results: the clean-up (M16) was designed on these pages and the feed (16b) was refined while looking at several evaluation sites; report 16c with that disclosed, keep the 6-site trial and fresh captures (M17) as separate evidence.

### Rejected proposals

<!-- Keep the date and the user's reason so the proposal does not recur. -->
