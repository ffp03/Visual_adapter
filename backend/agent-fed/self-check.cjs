'use strict';
// 2026-12-16, 16d self-check (owner decision 1A): show the writer the evidence
// while it can still revise the rule. Never select or repair candidates at submit.
const v3 = require('../../extension/procedure-v3.js');
const { redact } = require('../agent/outline.cjs');
const { Cross3Views, fragile, weak, READ2_GUIDANCE } = require('./read-views.cjs');

const SELFCHECK_GUIDANCE = READ2_GUIDANCE.replace('(40+ characters)', '(20+ characters)') + `
SELF-CHECK. Every preview returns selfCheck, deterministic findings on both pages.
unstable-selector: replace numbered, layout/utility, generic or bare-tag selectors with stable widget names.
exclude-removes-content: narrow or drop the exclude.
clutter-kept: verify safeExcludes and remove clutter.
unread-output: inspect unlabelled text for controls.
hidden-in-region (advisory): hidden text in a region; reveal it if it is content.
empty-widget: exclude placeholders that may fill on other pages.
altered-copy: allow repeated items or avoid shuffled slots.
missing-title / missing-price: restore the missing block.
render-failed: fix schema or region counts.
A submit with fix findings comes back once as a preview. Fix them or submit the same rule again to keep it. Nothing repairs your rule after submit. What you submit is used as is.`;
// 2026-12-16 (16d option A, 5 learning pages): leave the two-page prompt byte-identical.
const SELFCHECK5_GUIDANCE = SELFCHECK_GUIDANCE.replace('both pages', 'all learning pages') +
    '\nThe rule must work on all N learning pages, where N is inductionPages.';

const WIDGET = /(^|[-_])(related|recommend\w*|reward\w*|most-?viewed|also-?(bought|viewed|like\w*)|upsell|cross-?sell|you-may|trending|popular)([-_]|$)/i;
const stable = s => !fragile(s) && !weak(s);
const list = a => Array.isArray(a) ? a : [];
const largest = (a, b) => b.characters - a.characters;

function compact(entries, grouped = false) {
    const result = { findings: [], counts: {}, fix: 0 };
    const priority = f => !grouped && ['render-failed', 'missing-title', 'missing-price'].includes(f.kind) ? 2 : Number(f.severity === 'fix');
    entries.sort((a, b) => priority(b) - priority(a) || (b.characters || 0) - (a.characters || 0));
    for (const entry of entries) {
        if (result.findings.length === 14) break;
        const { kind, severity } = entry;
        const counts = { ...result.counts, [kind]: (result.counts[kind] || 0) + 1 };
        const next = { findings: [...result.findings, entry], counts, fix: result.fix + Number(severity === 'fix') };
        if (JSON.stringify(next).length <= 6000) Object.assign(result, next);
    }
    return result;
}

// classList.replace in CrossViews.rotate can normalize whitespace even after undo.
// Preserve the exact attribute bytes as well as the slot assignments.
function scoreCopies(views, rule) {
    const classes = new Map();
    for (const i of views.pages.slice(0, 2).keys()) for (const group of views.slotGroups(i))
        for (const { el, kind } of group) if (kind === 'class') classes.set(el, el.getAttribute('class'));
    try { return views.score(rule); }
    finally {
        for (const [el, value] of classes) if (el.getAttribute('class') !== value) el.setAttribute('class', value);
    }
}

// Named data attributes that outline.cjs (frozen) does not offer: data-component="most-viewed",
// data-link-name, data-section (news templates with hashed class names).
const ATTRS = /^(data-(component|link-name|section|module|widget|block|type|name|role|test-?id|qa)|aria-label)$/;
function attributeHints(node) {
    const tag = node.tagName.toLowerCase(), out = [];
    for (const { name, value } of node.attributes)
        if (ATTRS.test(name) && /^[A-Za-z][\w -]{1,40}$/.test(value) && !/\d/.test(value)) out.push(`${tag}[${name}=${JSON.stringify(value)}]`);
    return out.filter(h => redact(h) === h).slice(0, 3);
}

function selfCheck(views, rule, options = {}) {
    const cue = value => views.redactCue(value).slice(0, 60);
    const { pages } = views, findings = [], cache = new Map(), safe = new Map(), widgetSafe = new Map();
    const regions = list(rule?.regions).map(r => r?.selector).filter(s => typeof s === 'string');
    const excludes = list(rule?.exclude).filter(s => typeof s === 'string');
    const conflicts = views.readingConflicts?.() || [];
    const finish = () => {
        const check = compact(views.groupFindings ? views.groupFindings(findings, conflicts) : findings, !!views.groupFindings);
        // Like dropped-exclude, report each actionable replacement even on noisy pages.
        if (views.shortestSelector) for (const selector of new Set([...excludes, ...regions])) {
            const shorter = views.shortestSelector(selector);
            if (shorter.length >= selector.length) continue;
            check.findings.push({ kind: 'over-specific-selector', severity: views.advisoryStability ? 'check' : 'fix', selector: redact(selector), shorter: redact(shorter),
                advice: 'the same elements on every learning page; a shorter selector survives class changes between page versions' });
            check.counts['over-specific-selector'] = (check.counts['over-specific-selector'] || 0) + 1;
            if (!views.advisoryStability) check.fix++;
        }
        views.resolveAdvice?.(check);
        const offer = views.mergedRule?.(rule, check.findings);
        if (offer) check.mergedRule = offer;
        return check;
    };
    const add = (kind, fix, page, data, advice) => findings.push({ kind, severity: fix ? 'fix' : 'check', page, ...data, advice });
    function matches(s) {
        if (!cache.has(s)) cache.set(s, pages.every(d => v3.validSelector(s, d)) ? pages.map(d => v3.matches(d, s)) : null);
        return cache.get(s);
    }
    function hints(nodes, accept = () => true, forClutter = false) {
        const out = [], offered = [];
        for (const selector of new Set(nodes.flatMap(n => [...(views.readingSelector ? [views.readingSelector(n)].filter(Boolean) : []), ...views.selectorHints(n), ...attributeHints(n)]))) {
            // Only a bounded structural reading hint can bypass the bare-tag filter.
            // It still has to pass the cross-page clutterOnly check below.
            if (!stable(selector) && !(forClutter && views.structuralSelectors?.get(selector))) continue;
            const found = matches(selector);
            if (!found || !found.some(m => m.length) || !accept(selector, found)) continue;
            const hint = redact(views.shortestSelector?.(selector) ?? selector);
            if (views.shortestSelector) {
                // A single-class attribute hint can reintroduce the very
                // region suffix that the reading selector just discarded.
                if (offered.some(sets => sets.every((m, i) =>
                    m.length === found[i].length && m.every((el, k) => el === found[i][k])))) continue;
                offered.push(found);
            }
            out.push({ selector: hint, matches: found.map(m => m.length) });
            if (out.length === 3) break;
        }
        return out;
    }
    for (const [field, selectors] of [['exclude', excludes], ['region', regions]]) for (const selector of selectors) {
        if (stable(selector)) continue;
        const found = matches(selector);
        // 2026-12-16 (16d debugging, Guardian dev-19): a hashed class that names an element on every
        // learning page is stable for this site; flagging it made the agent drop a working exclude.
        if (views.groupFindings && found && found.every(m => m.length > 0)) continue;
        if (field === 'exclude' && found && views.keepClutterExclude?.(selector)) continue;
        // An exact alternative must name the first match too.
        const first = found?.find(m => m.length)?.[0];
        const alternatives = first ? hints([first], (_, sets) => sets.every((m, i) =>
            m.length === found[i].length && m.every((el, k) => el === found[i][k]))).map(h => h.selector) : [];
        add('unstable-selector', field === 'exclude' && !views.advisoryStability, null, { field, selector: redact(selector), alternatives },
            alternatives.length ? 'Use an equivalent stable selector.' : 'Name the widget itself or choose a narrower region.');
    }
    const scored = scoreCopies(views, rule);
    if (!scored) {
        for (const [i, doc] of pages.entries()) {
            let reason;
            if (views.previewChecks?.rule === rule) reason = views.previewChecks.renderFailures[i];
            else try { if (!v3.text(v3.render(doc, rule))) reason = 'empty-output'; }
            catch (error) { reason = error.message; }
            if (reason) reason = redact(reason).slice(0, 120);
            if (reason) add('render-failed', true, views.pageLabel(i), { reason }, 'Check the schema, region counts and exclusions.');
        }
        return finish();
    }
    const losses = new Map([...new Set(excludes)].map(s => [s, []]));
    const clutter = [], unread = [], hidden = [], widgets = [];
    for (const i of pages.keys()) {
        const page = views.pageLabel(i), seed = scored.checks[i], altered = scored.checks[i + pages.length];
        for (const label of ['title', 'price']) if (seed.summary[label + 'Kept'] === false) {
            const block = seed.missing.find(b => b.label === label);
            add('missing-' + label, true, page, { cue: cue(block?.cue), selectors: block?.selectors || [] }, 'Restore the ' + label + ' region or remove its exclusion.');
        }
        for (const b of seed.surplus) if (views.groupFindings ? b.characters > 0 : b.characters >= 20) clutter.push({ ...b, i });
        const metrics = ({ summary: s }) => ({ contentKeptShare: s.contentKeptShare, clutterCharactersInOutput: s.clutterCharactersInOutput });
        const before = metrics(seed), after = altered && metrics(altered);
        if (altered && (altered.invalid || (after.contentKeptShare ?? 1) <= (before.contentKeptShare ?? 1) - 0.02 ||
            after.clutterCharactersInOutput > before.clutterCharactersInOutput)) {
            const repeated = views.repeating(i, rule);
            if (repeated.length) add('altered-copy', true, page, { reason: 'repeating-region', selectors: repeated.map(k => redact(regions[k])) },
                'Use multiple:true or select a named container.');
            else {
                const tokens = views.slotGroups(i).flat().map(e => e.token);
                const all = [...regions, ...excludes, ...list(rule.reveal), ...list(rule.applicability?.anchors).map(a => a?.selector)].filter(s => typeof s === 'string');
                const selectors = [...new Set(all)].filter(s => tokens.some(t => s.includes(t))).slice(0, 10).map(redact);
                add('altered-copy', altered.invalid, page, { reason: 'slot-shuffle', selectors, before, after }, 'Replace slot names with descriptive selectors.');
            }
        }
        scanPage({ views, i, roots: regions.flatMap(s => matches(s)[i]), losses, matches,
            revealed: new Set(list(rule.reveal).flatMap(s => (typeof s === 'string' && matches(s)?.[i]) || [])), unread, hidden, widgets });
    }
    for (const [selector, pages] of losses) {
        if (views.excludeFinding) {
            // The regional walk determines applicability only. The reading
            // evidence for this selector is independent of the current rule.
            const finding = pages.some(p => p.removed) && views.excludeFinding(selector);
            if (finding) findings.push(finding);
            continue;
        }
        const characters = Math.max(...pages.map(p => p.content));
        // 2026-12-16 (16d debugging, iFixit dev-17): the comparison table was clutter on 4 learning
        // pages and content on 1; 'removes content' made the agent drop a correct exclude. When most
        // pages where the exclude removes text call that text clutter, report the disagreement.
        const asContent = pages.filter(p => p.content > 0), asClutter = pages.filter(p => p.removed > 0 && p.content === 0);
        if (views.groupFindings && characters && asClutter.length > asContent.length) {
            const labels = Object.fromEntries([...asClutter.map(p => [p.page, 'clutter']), ...asContent.map(p => [p.page, 'content'])]);
            add('reading-conflict', true, null, { selector: redact(selector), labels, characters, contentCues: asContent.map(p => ({ page: p.page, cue: p.cue })) },
                `Readings call what this exclude removes clutter on ${asClutter.length} pages and content on ${asContent.length}. A rule treats it the same on every page: keep the exclude if it is the same widget everywhere, drop it only if the content cue is the page's own subject.`);
            continue;
        }
        if (characters) add('exclude-removes-content', characters >= 40, null, { selector: redact(selector), characters, pages },
            'Drop this exclude or narrow it to the clutter widget.');
    }
    for (const { i, block, characters, cue: text, instances } of clutter.sort(largest).slice(0, views.groupFindings ? undefined : 6)) {
        const node = views.blockState[i].nodes.get(block), nodes = [node], map = views.maps[i], size = map.measure(node).characters;
        for (let up = node.parentElement; up && up !== pages[i].body && nodes.length < 4; up = up.parentElement) {
            if (map.measure(up).characters > 1.5 * size + 50) break;
            nodes.push(up);
        }
        // Detection test 2026-12-16: the stable name is often on a child of the reading block (DFRobot
        // section > div.product-reward-points), so children and grandchildren holding most of its text count.
        for (const child of node.children) for (const n of [child, ...child.children])
            if (map.allowed.has(n) && map.measure(n).characters >= 0.6 * size) nodes.push(n);
        const safeExcludes = hints(nodes, s => {
            if (!safe.has(s)) safe.set(s, views.clutterOnly(s));
            return safe.get(s);
        }, true);
        if (!safeExcludes.length && views.narrowClutterHint) {
            const hint = views.narrowClutterHint(i, block);
            if (hint) safeExcludes.push(hint);
        }
        add('clutter-kept', safeExcludes.length, views.pageLabel(i), { block, characters, cue: cue(text), safeExcludes, ...(views.groupFindings ? { instances } : {}) },
            safeExcludes.length ? 'Verify and exclude this widget.' : 'Find a precise widget name or narrow the region.');
    }
    for (const { node, page, ...data } of unread.sort(largest).slice(0, 5))
        add('unread-output', false, page, { ...data, selectors: hints([node]) }, 'Check for controls or other clutter.');
    // One advisory finding per page (detection test 2026-12-16): the scorer and the rendered output keep
    // hidden text, so per-element 'fix' findings filled the 14-finding cap on passing sites (9-14 each on
    // dev-09, dev-15, dev-28) and would have cost refused submits without changing the result.
    const hiddenByPage = new Map();
    for (const h of hidden) (hiddenByPage.get(h.page) || hiddenByPage.set(h.page, []).get(h.page)).push(h);
    for (const [page, items] of hiddenByPage) {
        items.sort((a, b) => Number(b.fix) - Number(a.fix) || largest(a, b));
        add('hidden-in-region', false, page, { count: items.length, characters: items.reduce((n, h) => n + h.characters, 0),
            items: items.slice(0, 3).map(({ node, fix, page: _, ...data }) => ({ ...data, unrevealedContent: fix, selectors: hints([node]),
                advice: data.readingLabel && data.readingLabel !== 'clutter' ? 'reveal' : 'exclude if clutter' })) },
            'Hidden text stays in the output but is not shown to the reader: add a reveal for content, exclude clutter.');
    }
    for (const { node, page, ...data } of widgets.sort(largest).slice(0, 14)) {
        const selectors = hints([node], (s, found) => {
            if (views.excludeVerdict) return views.clutterOnly(s);
            if (!widgetSafe.has(s)) widgetSafe.set(s, found.every((elements, i) =>
                !views.covered(i, s).some(b => b.label !== 'clutter') && elements.every(el => {
                    const host = views.blockAround(i, el);
                    return !host || host.label === 'clutter';
                })));
            return widgetSafe.get(s);
        }, !!views.excludeVerdict);
        if (views.excludeVerdict && !selectors.length) continue;
        add('empty-widget', true, page, { ...data, selectors }, 'Exclude this placeholder before it fills on other pages.');
    }
    views.reviewFindings?.(rule, scored.checks, findings, matches);
    return finish();
}

// Walk the union of the regions once. Attribute each piece of text to its
// innermost reading block so nested clutter does not count as lost prose.
function scanPage({ views, i, roots, losses, matches, revealed, unread, hidden, widgets }) {
    const cue = value => views.redactCue(value).slice(0, 60);
    const page = views.pageLabel(i), map = views.maps[i], labels = new Map(), containsBlock = new Set();
    const excluded = new Map(), totals = new Map(), groups = new Map(), regions = new Set(roots);
    const labelled = views.labelledNodes ? views.labelledNodes(i) : Object.entries(views.labels[i]).map(([id, entry]) => [views.blockState[i].nodes.get(id), entry]);
    for (const [node, entry] of labelled) {
        labels.set(node, { ...entry, size: map.measure(node).characters });
        for (let up = node; up && !containsBlock.has(up); up = up.parentElement) containsBlock.add(up);
    }
    for (const s of losses.keys()) {
        const total = { removed: [], content: [], largest: null };
        totals.set(s, total);
        for (const el of matches(s)[i]) {
            if (!excluded.has(el)) excluded.set(el, []);
            excluded.get(el).push(total);
        }
    }
    function visit(node, host, active, conceal, group) {
        if (!map.allowed.has(node) || (/^(INPUT|TEXTAREA|SELECT|OPTION|BUTTON)$/.test(node.tagName) && !views.disclosureButton?.(node))) return;
        host = labels.get(node) || host;
        if (excluded.has(node)) active = new Set([...active, ...excluded.get(node)]);
        let own, summary;
        if (!active.size) {
            if (!conceal && !(views.skipRevealed && revealed.has(node))) {
                const closed = node.tagName === 'DETAILS' && !node.hasAttribute('open');
                const invisible = node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true' ||
                    (node.hasAttribute('style') && (node.style?.display === 'none' || node.style?.visibility === 'hidden'));
                if (closed || invisible) {
                    if (closed && !invisible) summary = [...node.children].find(c => c.tagName === 'SUMMARY');
                    own = conceal = { parts: [], weights: {} };
                }
            }
            if (WIDGET.test(node.id) || [...node.classList].some(c => WIDGET.test(c))) {
                const { characters, text } = map.measure(node);
                if (characters < 20) widgets.push({ node, page, characters, cue: cue(text) });
            }
            if (!group && !host && !containsBlock.has(node) && map.measure(node).characters <= 400) group = node;
        }
        for (let child = node.firstChild; child; child = child.nextSibling) {
            if (child.nodeType === 1) visit(child, host, active, child === summary ? null : conceal, group);
            if (child.nodeType !== 3) continue;
            const text = child.nodeValue;
            if (active.size) {
                if (views.excludeVerdict) {
                    // Only record whether the exclude intersects region text.
                    // The full text accounting is cached per selector.
                    if (v3.norm(text)) for (const total of active) total.touchesText = true;
                    continue;
                }
                for (const total of active) {
                    total.removed.push(text);
                    if (!host || host.label === 'clutter' || host.label === 'conflict') continue;
                    total.content.push(text);
                    if (!total.largest || host.size > total.largest.size) total.largest = host;
                }
            } else {
                if (conceal) {
                    conceal.parts.push(text);
                    if (host) conceal.weights[host.label] = (conceal.weights[host.label] || 0) + v3.norm(text).length;
                }
                if (!host) {
                    const target = group || node;
                    if (!groups.has(target)) groups.set(target, []);
                    groups.get(target).push(text);
                }
            }
        }
        if (own) {
            const text = v3.norm(own.parts.join('')), characters = text.length;
            const readingLabel = Object.keys(own.weights).sort((a, b) => own.weights[b] - own.weights[a])[0] || null;
            const fix = readingLabel === 'content' && own.weights.content > characters / 2 && !revealed.has(node);
            if (characters >= 40) hidden.push({ page, node, characters, cue: cue(text), readingLabel, fix });
        }
    }
    for (const root of regions) {
        let nested = false, host;
        const active = new Set();
        for (let up = root.parentElement; up; up = up.parentElement) {
            if (regions.has(up)) { nested = true; break; }
            host ||= labels.get(up);
            for (const total of excluded.get(up) || []) active.add(total);
        }
        if (!nested) visit(root, host, active, null, null);
    }
    for (const [s, total] of totals) losses.get(s).push(views.excludeVerdict ? { removed: total.touchesText } :
        { page, removed: v3.norm(total.removed.join('')).length,
            content: v3.norm(total.content.join('')).length, cue: cue(total.largest?.cue) });
    for (const [node, parts] of groups) {
        const text = v3.norm(parts.join(''));
        if (text.length >= 4) unread.push({ node, page, characters: text.length, cue: cue(text) });
    }
}

class SelfCheckViews extends Cross3Views {
    get synthesize() { return undefined; }
    preview(rule) {
        // Both Read2 and Synth can ask for the same preview during one review.
        if (this.reviewing?.preview) return this.reviewing.preview;
        if (this.pages.length > 2) this.collectPreviewChecks = true;
        try {
            const result = super.preview(rule);
            // A malformed rule must not hide the gate's own reasons from the writer.
            try { result.selfCheck = selfCheck(this, rule); }
            catch (error) { result.selfCheck = { findings: [], counts: {}, fix: 0, error: 'self-check-failed' }; }
            if (this.reviewing) this.reviewing.preview = result;
            return result;
        } finally { delete this.previewChecks; delete this.collectPreviewChecks; }
    }
    reviewSubmit(rule) {
        const key = JSON.stringify({ ...rule, provenance: undefined });
        if (this.refused?.has(key) || this.refused?.size >= 2) return null;
        const current = this.reviewing = {};
        let review;
        try { review = super.reviewSubmit(rule); }
        finally { delete this.reviewing; }
        const response = review?.response || current.preview;
        const { fix } = response.selfCheck;
        if (!review && (!response.accepted || !fix)) return null;
        this.refused.add(key);
        if (!fix) return review;
        return { reasons: [...(review?.reasons || []), 'self-check:' + fix],
            response: { ...response, submitRefused: `Self-check found ${fix} problems marked fix. Fix them and submit, or submit this same rule again to keep it.` } };
    }
    trialData(rule) {
        let check = null;
        try { check = rule ? selfCheck(this, rule) : null; } catch (error) { check = { error: 'self-check-failed:' + error.message }; }
        return { ...super.trialData(rule), selfCheckAtSubmit: check };
    }
}

module.exports = { selfCheck, SelfCheckViews, SELFCHECK_GUIDANCE, SELFCHECK5_GUIDANCE };
