# AIIPCC69233 revision

Tracked plan for the revision; milestones.json holds the milestone list and status. The detailed
state and history stay in REVISION-PROGRESS.md (repository root).

## Purpose / Big Picture (owner's words)

Current purpose (owner "R" 2026-12-15 to this exact text): Make the site-rule agent reliable enough for human testing ('how reliable it is so we can actually have human testing on it', owner 2026-12-12), measured on held-out pages of the 40 evaluation sites and the 30 development sites with the 2026-12-14 pass rule, and on fresh captures (milestone 17). The manuscript revision is kept as history; hosting and user-study logistics are outside scope.

History (manuscript revision, done; owner 2026-12-12 "the publication is done but we are working on the tool for real use"):

Goal (confirmed 2026-11-20, extended 2026-11-23): answer the AIIPCC69233 reviewers with new
evidence and a revised paper by the submission deadline 2026-11-26. Redesign how rules are
generated and evaluated so the agent's contribution can be measured fairly ("improve the agent's
capability of creating a better site wise rule. the goal is to surpass the existing rule base
methods", 2026-11-21), add the privacy safeguards the reviewers asked for, rerun on a larger
corpus, then revise the manuscript. The paper's claim is low-cost access to AI services ("the
true accessibility we are claiming is access to AI service with low cost. That's the main
contribution of this paper and those disclaim should not be softened or diminished", 2026-11-23);
it makes no low-vision usability claim (no user study).

Done means:
- The site-wise agent rule beats the deterministic reader and Mozilla Readability on held-out
  pages, with site-clustered intervals, reported as measured.
- Rule generation is an evaluated multi-page agent procedure scored against references
  independent of the reader; 40 sites x 5 pages corpus, with a user/Randy audit of about 20% of
  the references.
- Comparators, ablations and a second model on the same pages; extension sends minimized,
  de-identified input, discloses and asks before generating, offers fallback.
- Sanitized results exported to the paper project.
- Revised manuscript in the VDE template, at most 7 pages, anonymous, with a point-by-point
  response letter, checked by the user. Submission stays with the user/Kevin.

## Approach (owner's words)

- 2026-12-12 owner: "So our solution is a combination of rule-based as well as agent ... the rule will narrow down the information we send to the agent and the agent will figure out how to handle this particular case." Chose "a": the agent decides per site from fed evidence (flagged blocks, its own trial errors); hand-written clean-up kept as a switchable safety net.
- 2026-12-14 owner: "Our most gain is from rules. The agent is under untilzies. We need to narrow down focus on improving agent capability"
- 2026-12-15 owner "R" (after journal 15): tune on the 22 tuning sites, smallest trial on the 10 new tuning sites first, confirm on the 8 check sites, then the 40 evaluation sites, within the $10 API budget.

## Decision Log

- 2026-11-20 Owner: "the task is quite straight forward... no need to stop for me to review. you can continue all the way"; reference audit (milestone 4) stays with the user/Randy, in parallel.
- 2026-11-22 Owner: "A" to fix the two bugs first (milestones 8-10 added); no-rule sites are a bug.
- 2026-11-23 Owner: "A" v6 is the main result, v5 reported as the earlier run.
- 2026-11-23 Owner: claim = low-cost access to AI services at full strength; no low-vision usability claim; run the local model and Codex on the latest code (milestone 10b); "A, I want you to carry on everything without me, unless something is out of expectations".
- 2026-11-23 Owner: "b" keep all four self-citations [3]-[6], cited in the third person. Page budget up to 7 pages; title stays.
- 2026-11-23 Owner: "your message missed the progress and goal. you need to fix that before you continue". Plan registered here; every milestone report states the goal and the milestone status. Next: milestone 13 builder fixes.
- 2026-11-23 Agent: milestone 13 built (7-page anonymous Word/PDF, response letter Doc); waiting for the owner's check. Next: act on the owner's comments; submission stays with the owner/Kevin.
- 2026-11-23 Owner: "for your q, a" (A: align the extension to the evaluated output-only check; remove the caveat in Sections 4.2 and 6). Milestone 13 check still pending.
- 2026-11-23 Owner (m13 check): "1. fig resolution not enough. 2. table width should fit content. and bold best values. 3. highlight parts that you have made major changes. 4. letter should be polite and quote the newly added/revised part directly. 5. ref citation should be shorthanded so we can add more analysis". Page-rule A/B left unanswered (keep 7).
- 2026-11-23 Owner: "cut the mentioning on earlier run. you can use the space for more results details."
- 2026-11-23 Owner on the abstract results: "you explanation is poor. the point is how much better our tool is and how much saving it can be. you give numbers with no obvious meaning". Abstract rewrite authorized (abstract hash updated).
- 2026-11-23 Owner: "we need to settle down on that abstract together first. And then you carry out the idea from the abstract to the rest of the manuscript". Abstract positioning agreed with the owner before further manuscript changes.
- 2026-11-23 Owner on the abstract draft: "The position is okay, but the writing is very, very bad... adding too much information into one sentence... Only adding information that helps to justify your story... What is meant by web reading? ... this will be called as a semi-structural data... not structured enough so you can use some SQL language to process it". Positioning A accepted; rewrite in short sentences, frame the data as semi-structured.
- 2026-11-23 Owner: "1.7 times as often as Mozilla Readability, the reader built into Firefox - poor way to explain the benefit"; "100,000 page views ... pretty arbitrary ... a very bad choice of showing the number". Reframe benefit and saving without arbitrary scale.
- 2026-11-24 Owner: "you're showcasing the relative number when necessary, saying we can recognize 46 out of 100 pages... seems very low, but you need to do the comparison to the best tool out there... how much percentage higher than that one?"; on cost: "the way you present it makes no sense... 1 cent, whatever, like what's the saving... Earlier you mentioned about it's over millions of views under how much dollar. That's the point". Show percent higher than Readability, and the total cost over a large number of views versus per-page generation.
- 2026-11-24 Owner: "No, it's too hard to read. So what scenario? ... how people would know what is renewal every month means? ... running a model on every page. Like, what does that mean? ... how people are supposed to know that is you're using these numbers for comparison?" State the scenario explicitly and name both options being compared in plain words.
- 2026-11-24 Owner: "No, very, very bad. This is abstract, right? You have no space to explain everything in so many words. What's the key message you want to deliver?" State the key message first; results in two short sentences.
- 2026-11-24 Owner: "A" (key message and two-sentence results accepted: 67% more often than Readability; under USD 1 a year vs more than USD 3,000 for a million views). "I don't understand your earlier question 2, which makes no sense." Re-ask the per-page cost source in plain words.
- 2026-11-24 Owner: "A" (per-page cost: say it was measured with the same model on the same 120 pages, no earlier-run mention; the earlier run's other results come out of the paper).
- 2026-11-24 Owner: "A" (short abstract accepted; carry it through the manuscript). "codex usage is running out, so you should not using that. Just run that yourself. If you need, you can call a Sonnet subagent to review your work, but you need to identify the correct review skill first."
- 2026-11-24 Owner: "B is ok" (abstract: "a widely used tool" instead of "the leading existing tool"; "when a rule is used, ... the page stays on the device" instead of "the page is not sent to an AI provider").
- 2026-11-24 Owner: "You can narrow the highlights parts" (highlight only the passages the letter quotes).
- 2026-11-24 Owner: "When you adjust table width, did you consider heading? With more room, you can include more details in exp, what can be added?"
- 2026-11-24 Owner: "What can be added to help with reviewer comments" (map possible additions to reviewer points).
- 2026-11-24 Owner: "A and c. Ablation is no longer needed as we are dropping the fallback, just make sure we are clear in response and never mentioned the fallback in methodology" (add cost sensitivity and results by page type; remove the fallback from the method and say so clearly in the letter).
- 2026-11-24 Owner: "the writing in general are very, very bad ... it sounds like a general study report because it's kind of lacking the point ... how would you expect people understand which column is our work and which ones are for comparison? ... your choice of column widths are still questionable. I feel like you need to build a proper skill for that ... quite AI-ish writing ... a readability skill you can borrow from the proposal agent ... only after you fix the first issue ... do the analysis first and let me know your understanding of the issue I'm talking about before you actually making the changes"
- 2026-11-24 Owner: "a" (go ahead: fix points and names first, then the table-width skill, rebuild, then the readability pass).
- 2026-11-24 Owner: "codex is available. you can use" (run the readability pass with the readability-check Codex readers).
- 2026-11-25 Owner: "check the writing to abstract and p1 in intro. why it is odd to read" (analysis first).
- 2026-11-25 Owner: "the letter need better formatting".
- 2026-11-25 Owner, on the draft abstract opening "Many people cannot use AI services: a subscription costs money, a model key takes setup, and every request sends the user's data to a provider.": "still odd".
- 2026-11-25 Owner: "The first line should start with the problem directly, which is people cannot afford AI. Right? So none of your version provide that. Your original saying in that direction, but it's too short. And it's almost like a summary".
- 2026-11-25 Owner: "A" (use the affordability-first openings for the abstract and Introduction paragraph 1; repair the rest of the abstract and the sentence joins in Section 1; absolute rates instead of "67% more"; update letter quotes; rebuild at 7 pages).
- 2026-11-25 Owner: "No one is going to turn them on for now. Any walk around ?" then "Send a prompt to my local agent so they will build a document. I already have this project locally, but it's out of date right now" (local Word export of the it14 docx).
- 2026-11-25 Owner: "So what do we need to send? I think the Word, PDF, and as well the letter. Is that all three? And create a draft of email go back to Kevin with the file you have and the missing file I will attach locally".
- 2026-11-25 Owner: "use my workplace api" then "check skill from email agent" (create the Gmail draft to Kevin with the workplace Gmail route of the EmailAssistant drafting skill).
- 2026-11-25 Owner: "Can you make sure there's no placeholder information, any comments in those files before I send them out?" (checked: none found).
- 2026-12-12 Owner: "check the result again, it make no sense of only able to achieve 50% sucess. shopping and list page are mostly wrong but why?" (diagnose why the AI-written rule fails on shopping and list pages).
- 2026-12-12 Owner: "the publication is done but we are working on the tool for real use. estimate how far the tool is for long term user test" (read-only readiness estimate of the extension and service for a long-term user test).
- 2026-12-12 Owner: "I'm talking about how well this extension is, how reliable it is so we can actually have human testing on it. I'm criticizing your algorithm development ... our algorithm development is not well done enough or at all. And I'm criticizing how you actually doing your work. It's very poorly done" (assess the rule algorithm's reliability honestly; no planning of hosting/study logistics).
- 2026-12-12 Owner: "I want you to take the lead and post your work and analysis along the way. I will check in your work from time to time, but don't stop until you finish analyzing all 15. And as well as making improvement on it. So you should only stop once you either hitting a significant roadblock or significant progress. Otherwise, I will just check in your work from time to time. You go ahead on yourself"
- 2026-12-12 Owner (asked whether the solution is rules narrowing information for an agent that handles each case): "So our solution is a combination of rule-based as well as agent ... assuming we feeding it with proper information through rule ... the rule will narrow down the information we send to the agent and the agent will figure out how to handle this particular case. Is that what you are doing?" Then chose "a": agent-centred next step: the agent, while writing a site rule, sees blocks flagged by fixed detectors (with reasons) and its own trial errors (title/price missing, order, clutter left) and decides per site; regenerate rules for the 40 sites with new DeepSeek calls up to 300 requests and $2; compare agent alone vs agent + M16 clean-up vs agent fed the flags; hand-written clean-up kept as a switchable safety net.
- 2026-12-12 Owner (after the 16b development trial): "So help me understand what you have achieved . Essentially how small the page you are sending it to the agent? Obviously, the smaller one is correct one. And if so, yeah, how small that is in comparing to say a previous version that I would assume you send everything to agents?" Answer given: neither version sends the page; the agent gets an outline (pooled first message / raw HTML of the two induction pages about 2%); the fed arm adds ~1,700 instruction characters and 400-8,500 characters per preview and ~1.5x total input per site. No decision yet on 16c or on a reduced-input trial.
- 2026-12-13 Owner (on 16b decisions): "We need to improve our method before expand. Discuss why agent struggling to achieve and whether more or less information would help." No 16c expansion; analyse failure causes and the information question first.
- 2026-12-13 Owner (choosing the method change to try first, options A block-judging / B cross-page check / C reduced input / D layout information): "d should be prioritize. what is your plan"
- 2026-12-13 Owner (on the layout plan): "So isn't the easiest way is just to replace the DeepSeek model with something else? By the way, I think DeepSeek do have a tool for OCR. I don't know if that can help with the layout. So that might be one path. Another path is just using this Qwen model running on my lab computer"
- 2026-12-13 Owner chose "a": keep DeepSeek as the agent; lab Qwen (fallback DeepSeek-OCR) reads the saved screenshots of the 6 development sites into layout maps matched to outline lines; then DeepSeek with layout on those 6 sites (about 35 DeepSeek requests). Approves the lab Qwen screenshot reading and the ~35-request trial.
- 2026-12-13 Owner (after the layout trial, journal 7; options A block judging from layout with an unseen-page check, dev trial ~40 requests / B 16c fed agent 40 sites / C both) chose "a": build block judging offline, then trial on the same 6 development sites (about 40 DeepSeek requests). The 6-vs-12 site scope stays open.
- 2026-12-13 Owner (after the block-judging trial, journal 8; options A forum rerun ~3 requests to confirm the title fix, then block judging on the 40 evaluation sites (16c) within the 175 requests left / B 16c directly / C other 6 dev sites first) chose "a". Approves ~3 requests on dev-10 (+5 dev share) and the 16c block-judging run on the 40 evaluation sites within the remaining approved requests.
- 2026-12-14 Owner (after 16c, journal 9; options A settle on today's agent + clean-up and prepare human testing / B one more judging round / C stop): "Our most gain is from rules. The agent is under untilzies. We need to narrow down focus on improving agent capability"
- 2026-12-14 Owner (after the gap diagnosis, journal 10; 16d and trial questions pending): "I think you need to do some research yourself to figure out the best approach rather than reinvent the wheel."
- 2026-12-14 Owner (after journal 11; options 1A add milestone 16d / 2A build the "reading check" arm offline with a dry run, then trial vs today's agent on the 6 untried dev sites, ~60-70 requests; asked +80 DeepSeek requests up to $0.15): "r" = 1A, 2A and the +80 requests / $0.15 approved.
- 2026-12-14 Owner (after journal 12, reading check 16/18 = today's agent; options A fix + trial on harder dev sites / B widen / C stop): "So I want you to be a thomas and try out up to three method from literature and for each method you can go up to three iterations to for fixing bugs for adapting them for our purpose. So you have about nine attempts in total. And you don't need to stop and wait me for approval. You already have the approval for iterate up to those nine iterations. And your goal is to achieve the near perfect result. For example, with less than 10% clutter, it should achieve 95% it should have passed 95% of the pages" (read as: work autonomously; up to 3 literature methods x 3 iterations = 9 attempts, model calls for them approved; target: >=95% of pages pass with clutter < 10%).
- 2026-12-15 Owner (after journal 13: cross2 34/36 twice, 2 fails reading-vs-reference; questions 1 A run cross2 on the 40 eval sites with +300 requests / +$0.30 to $4.72 cap (rec) / B ninth dev attempt / C stop; 2 A keep references, report the two pages as disagreements (rec) / B owner reviews them): "r" = 1A and 2A: 40-site cross2 run approved, budget 3,487 requests and $4.72; references unchanged.
- 2026-12-15 Owner (after journal 14, cross2 on the eval sites usable 88 / pass 77 vs today alone 94 / 86; options A close 16d / B offline replay / C enlarge the dev set; then asked how the dev pages were chosen): "grow the dev set to match the eval mix. you can go ahead with $10 budget on api" (read as: C; new development sites and pages captured to match the evaluation category mix; API budget $10 for this work).
- 2026-12-15 Owner (after journal 15: 16e done, 30 dev sites, ctl 56/90 vs cross2 67/90 [corrected in journal 15b: ctl 59/90, cross2 70/90, both 18/30 on the new tuning sites; the owner's "R" stands]; questions 1 A accept 16e (rec) / B review references; 2 A 16d: tune on the 22 tuning sites against the failure kinds, smallest trial on the 10 new tuning sites first, confirm on the 8 check sites then the 40 eval sites, within the remaining $10 (rec) / B stop tuning, cross2 + clean-up, go to 17 / C stop; 3 A set the Purpose to the quoted reliability text (rec) / B other wording): "R" = 1A, 2A, 3A.
