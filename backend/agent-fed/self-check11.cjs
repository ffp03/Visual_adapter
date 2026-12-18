'use strict';
const v3 = require('../../extension/procedure-v3.js');
const { redact } = require('../agent/outline.cjs');
const { SelfCheck10Views, READ10_PROMPT, SELFCHECK10_GUIDANCE } = require('./self-check10.cjs');
const { Reading11 } = require('./reading11.cjs');

const DETAILS = 'Nested blocks can be widgets or controls. Label each separately and judge the host on the remaining text. shared:true means sel also matches other elements on that page.';
const READ11_PROMPT = READ10_PROMPT + '\n' + DETAILS;
const SELFCHECK11_GUIDANCE = SELFCHECK10_GUIDANCE
    .replace(/ A submit whose reading check[^\n]*/, '')
    .replace(/unstable-selector:[^\n]*/, 'unstable-selector and over-specific-selector are advisory. Verify the suggested alternatives.')
    .replace(/A submit with fix findings[^\n]*/, 'A previewed submit with safe clutter fixes or dropped excludes can come back once for review.')
    .replace(', and the following submit is used as is', '')
    .replace('readings disagree on a selector', 'readings disagree or evidence is limited')
    .replace(/mergedRule lists[^\n]*/, 'mergedRule offers only clutter-only excludes, including earlier ones. Review selectorsOmitted before using it.')
    .replace(/\nover-specific-selector means[^\n]*/, '') +
    '\nshared:true means the selector also names other elements on that page.' +
    '\nThe final rule is your best gate-accepted checked rule by the self-check measure (lost content, retained clutter and missing titles or prices, with close calls favoring your submission), so preview the rule you want and submit it.';

const norm = s => v3.norm(s.replace(/[\u200B-\u200D\u2060\uFEFF]/g, ''));

class SelfCheck11Views extends SelfCheck10Views {
    get readPrompt() { return READ11_PROMPT; }
    get advisoryStability() { return true; }
    // v3.clean preserves button children and clears form values before rendering.
    disclosureButton(node) { return node.tagName === 'BUTTON'; }
    groupControl(node) { return node.tagName === 'BUTTON' || node.getAttribute('role') === 'button'; }
    signature(node) {
        const name = super.signature(node);
        if (name || !this.groupControl(node)) return name;
        return this.selectorHints(node).find(s => /\[(aria-label|data-[\w-]+)=/.test(s) && !/\d/.test(s));
    }
    renderedText(output) { return v3.norm(output.textContent); }
    splittable(i, node, max) {
        if (!super.splittable(i, node, max)) return false;
        // A single child can be a widget surrounded by loose text. Keep
        // the same 85% coverage condition as the multi-child partition.
        const children = this.textChildren(i, node), map = this.maps[i];
        return children.length !== 1 || map.measure(children[0]).characters >= 0.85 * map.measure(node).characters;
    }

    // Called by the base constructor after group membership is final.
    extendReading(i, blocks, layout) {
        this.structuralSelectors ??= new Map();
        this.reading ??= new Reading11(this);
        this.reading.extend(i, blocks, layout);
    }
    readingSelector(node) {
        if (this.reading?.names.has(node)) return this.reading.names.get(node);
        return this.signature(node);
    }
    readingCheck(i, ...args) {
        const check = super.readingCheck(i, ...args);
        if (!check.error) for (const entry of [...check.missing, ...check.surplus]) {
            if (this.blockLists[i].some(b => b.id === entry.block && b.shared)) entry.shared = true;
        }
        return check;
    }
    trialData(rule, checked) {
        if (!checked) return super.trialData(rule);
        return { labels: this.labels, readingCheckAtSubmit: checked.pages.map(p => p.readingCheck), selfCheckAtSubmit: checked.selfCheck };
    }

    setLabels(i, labels) {
        const skipped = super.setLabels(i, labels);
        this.verdicts = new Map();
        this.pieceIndex = [];
        this.conflicts = null;
        return skipped;
    }
    readingConflicts() {
        // A shared name isn't a block identity. Keep those owners separate
        // so a more precise selector can still isolate the clutter.
        if (!this.conflicts) {
            const shared = new Set(this.blockLists.flat().filter(b => b.shared).map(b => b.sel));
            this.conflicts = super.readingConflicts().filter(f => !shared.has(f.sel));
        }
        return this.conflicts;
    }
    // Index only text parents. Each verdict visits the union of the matched
    // subtrees, without rescanning all prose for every proposed widget.
    indexPieces(i) {
        this.pieceIndex ??= [];
        if (this.pieceIndex[i]) return this.pieceIndex[i];
        const { labels, pieces, unlabelled } = this.ownedText(i), byParent = new Map();
        const add = (parts, label, vote = label) => {
            for (const { parent, text } of parts) {
                if (!byParent.has(parent)) byParent.set(parent, { label, vote, text: '' });
                byParent.get(parent).text += text;
            }
        };
        for (const [owner, parts] of pieces) {
            const { label, block } = labels.get(owner);
            // Preserve the local vote for explaining disagreement. Conflicting
            // pieces remain neutral in the character totals and readingCheck.
            add(parts, label, this.labels[i][block].label);
        }
        add(unlabelled, 'unlabelled');
        return (this.pieceIndex[i] = byParent);
    }
    pageEvidence(i, selector) {
        const page = { page: this.pageLabel(i), content: 0, clutter: 0, unlabelled: 0, conflict: 0 };
        let matched;
        try { matched = new Set(v3.matches(this.pages[i], selector)); }
        catch { return page; }
        if (!matched.size) return page;
        const index = this.indexPieces(i), votes = new Set();
        const visit = node => {
            const part = index.get(node);
            if (part) {
                const text = norm(part.text);
                if (text) {
                    const label = ['title', 'price'].includes(part.label) ? 'content' : part.label;
                    page[label] += text.length;
                    votes.add(part.vote);
                    if (['title', 'price', 'content'].includes(part.vote) && !page.cue) page.cue = this.redactCue(text).slice(0, 60);
                }
            }
            for (const child of node.children) visit(child);
        };
        outer: for (const node of matched) {
            for (let up = node.parentElement; up; up = up.parentElement) if (matched.has(up)) continue outer;
            visit(node);
        }
        if (votes.size) page.label = [...votes].join('+');
        return page;
    }
    excludeVerdict(selector) {
        this.verdicts ??= new Map();
        if (this.verdicts.has(selector)) return this.verdicts.get(selector);
        const pages = this.pages.map((_, i) => this.pageEvidence(i, selector));
        const total = key => pages.reduce((n, p) => n + p[key], 0);
        const content = total('content'), clutter = total('clutter');
        const evidence = pages.filter(p => p.content + p.clutter >= 20);
        const agreed = evidence.filter(p => p.content).length >= 2 && !evidence.some(p => p.clutter);
        // Review 2026-12-16: text the readings dispute (conflict) is not evidence of clutter, and
        // unlabelled text must not outweigh it; the earlier clutterOnly refused both cases.
        const unlabelled = total('unlabelled'), conflict = total('conflict');
        const kind = !content && !conflict && clutter && unlabelled <= clutter ? 'clutter-only' : agreed ? 'removes-content' : 'mixed';
        const verdict = { kind, content, clutter, unlabelled, conflict, pages };
        this.verdicts.set(selector, verdict);
        return verdict;
    }
    clutterOnly(selector) { return this.excludeVerdict(selector).kind === 'clutter-only'; }
    previouslyRemovedClutter(selector) { return this.clutterOnly(selector); }
    mergedRule(rule, findings) {
        const offer = super.mergedRule(rule, findings);
        if (!offer) return;
        // The inherited offer also copies the current excludes. Don't offer
        // to keep one that the verdict would never recommend adding.
        const omitted = offer.rule.exclude.filter(s => !this.clutterOnly(s));
        if (omitted.length) {
            offer.rule.exclude = offer.rule.exclude.filter(s => this.clutterOnly(s));
            offer.selectorsOmitted = omitted.map(redact);
        }
        return offer;
    }
    droppedFinding(selector) {
        const v = this.excludeVerdict(selector);
        if (v.kind !== 'clutter-only') return;
        return { kind: 'dropped-exclude', severity: 'fix', page: null, selector: redact(selector), characters: v.clutter,
            pages: v.pages.filter(p => p.clutter).map(p => p.page), advice: 'Your last checked rule excluded only clutter here. Keep the exclude unless you meant to drop it.' };
    }
    excludeFinding(selector) {
        const v = this.excludeVerdict(selector);
        const data = { page: null, selector: redact(selector), characters: Math.max(...v.pages.map(p => p.content + p.conflict)) };
        if (v.kind === 'removes-content') return { ...data, kind: 'exclude-removes-content', severity: 'fix', pages: v.pages,
            advice: 'Drop this exclude or narrow it to the clutter widget.' };
        if (v.kind !== 'mixed' || !(v.content || v.conflict)) return;
        return { ...data, kind: 'reading-conflict', severity: 'check',
            labels: Object.fromEntries(v.pages.filter(p => p.label).map(p => [p.page, p.label])),
            contentCues: v.pages.filter(p => p.cue).map(({ page, cue }) => ({ page, cue })),
            advice: 'The readings give limited or conflicting evidence. Check the content cues before changing this exclude.' };
    }
    narrowClutterHint(i, block) {
        const nodes = this.nodesFor(i, block);
        for (const selector of this.reading.exact(i, nodes, this.reading.narrower(nodes[0]))) {
            if (this.clutterOnly(selector)) return { selector, matches: this.pages.map(doc => v3.matches(doc, selector).length) };
        }
    }
    groupFindings(findings, conflicts) {
        const grouped = super.groupFindings(findings, []);
        const seen = new Set(grouped.filter(f => f.kind === 'reading-conflict').map(f => f.selector));
        const disputed = new Set(conflicts.map(f => f.sel));
        for (const f of grouped) if (f.kind === 'clutter-kept' && f.sel) {
            if (this.blockLists.some(blocks => blocks.some(b => b.sel === f.sel && b.shared))) f.shared = true;
            const v = this.excludeVerdict(f.sel);
            if (v.content && v.clutter) disputed.add(f.sel);
        }
        for (const sel of disputed) {
            if (seen.has(sel)) continue;
            const f = this.excludeFinding(sel);
            if (f?.kind === 'reading-conflict') grouped.push({ ...f, sel });
        }
        return grouped;
    }
    resolveAdvice(check) {
        // The stability and altered-copy probes know nothing about reading
        // labels. Never let them countermand text evidence.
        const keep = new Set(), drop = new Set();
        for (const f of check.findings) {
            if (f.kind === 'exclude-removes-content') drop.add(f.selector);
            if (f.kind === 'dropped-exclude') keep.add(f.selector);
            for (const h of f.safeExcludes || []) keep.add(h.selector);
            if (f.kind === 'empty-widget') for (const h of f.selectors) keep.add(h.selector);
        }
        check.findings = check.findings.filter(f => {
            if (f.kind === 'altered-copy' && f.reason === 'slot-shuffle' && f.selectors.length) {
                f.selectors = f.selectors.filter(s => !keep.has(s) && !this.clutterOnly(s));
                if (!f.selectors.length) return false;
            }
            if (f.kind === 'unstable-selector' && keep.has(f.selector)) return false;
            if (f.kind === 'over-specific-selector' && (keep.has(f.selector) || drop.has(f.selector))) return false;
            return true;
        });
        check.fix = 0;
        check.counts = {};
        for (const f of check.findings) {
            check.counts[f.kind] = (check.counts[f.kind] || 0) + 1;
            if (f.severity === 'fix') check.fix++;
        }
    }
}

module.exports = { SelfCheck11Views, READ11_PROMPT, SELFCHECK11_GUIDANCE };
