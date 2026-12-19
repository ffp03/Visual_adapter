'use strict';
const v3 = require('../../extension/procedure-v3.js');
const { redact } = require('../agent/outline.cjs');
const { priceCue } = require('./price-cues.cjs');
const { SelfCheck13Views, READ13_PROMPT, SELFCHECK13_GUIDANCE } = require('./self-check13.cjs');

const READ14_PROMPT = READ13_PROMPT;
// 2026-12-19 (owner Q11 A): the repetition parts (reveal-repeats-text, tested reveal hints, repeated
// characters in final selection) are switched off. The no-model replay on 70 saved runs (2026-12-18)
// showed they rested on a wrong diagnosis (FastAPI repeats the same with or without the reveal; the
// measure counts visible text while the scorer counts all output text), fired only on passing sites
// and made eval-24 worse. They stay available for tests through repetitionChecks.
const CONTENT_OUTSIDE = '\ncontent-outside-regions: multiple readings agree you missed visible content. Verify the cue and add a region or widen one to include it.';
const SELFCHECK14_REPETITION_GUIDANCE = SELFCHECK13_GUIDANCE
    .replace('reveal it if it is content.', 'use only tested hints for content and preview any reveal.')
    .replace('retained clutter and missing', 'retained clutter, repeated text and missing') +
    '\nreveal-repeats-text: this reveal adds repeated text. Drop it or target only the missing block.' + CONTENT_OUTSIDE;
const SELFCHECK14_GUIDANCE = SELFCHECK13_GUIDANCE + CONTENT_OUTSIDE;

const SHINGLE = 8, REPEAT_LIMIT = 200, REVEAL_FACTOR = 3;
const MIN_PAGES = 2, MIN_CHARACTERS = 40;
const LEAVE_HIDDEN = 'The text repeats text already shown or the selector reveals other hidden blocks. Leave it hidden or find a narrower selector.';

function repeatedCharacters(text) {
    const words = text.trim().split(/\s+/), seen = new Set();
    let characters = 0, countedThrough = -1;
    for (let end = SHINGLE - 1; end < words.length; end++) {
        const start = end + 1 - SHINGLE;
        const key = words.slice(start, end + 1).join(' ');
        if (seen.has(key)) {
            // Overlapping repeated windows contribute the union of their words.
            for (let k = Math.max(start, countedThrough + 1); k <= end; k++) characters += words[k].length;
            countedThrough = end;
        } else seen.add(key);
    }
    return characters;
}

// v3 keeps concealed text in textContent. Only the repetition measure and
// reveal probes need the visible words. Keep the reading's ownership unchanged.
const BLOCK = /^(ARTICLE|ASIDE|BR|DD|DETAILS|DIV|DL|DT|FIGCAPTION|FIGURE|H[1-6]|HR|LI|MAIN|OL|P|PRE|SECTION|SUMMARY|TABLE|TD|TH|TR|UL)$/;
function hidden(node) {
    if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return true;
    if (!node.hasAttribute('style')) return false;
    const style = node.style;
    return style?.display === 'none' || ['hidden', 'collapse'].includes(style?.visibility) ||
        style?.getPropertyValue('content-visibility') === 'hidden' || parseFloat(style?.opacity) === 0;
}
function closed(node) { return node.tagName === 'DETAILS' && !node.hasAttribute('open'); }
function summary(node) { return [...node.children].find(child => child.tagName === 'SUMMARY'); }

function visibleParts(root, skip) {
    const parts = [];
    function visit(node) {
        if (skip?.(node) || hidden(node) || /^(INPUT|TEXTAREA|SELECT|OPTION)$/.test(node.tagName)) return;
        const boundary = BLOCK.test(node.tagName);
        if (boundary) parts.push(null);
        if (closed(node)) {
            const head = summary(node);
            if (head) visit(head);
        } else for (let c = node.firstChild; c; c = c.nextSibling) {
            if (c.nodeType === 3) parts.push(c.nodeValue);
            if (c.nodeType === 1) visit(c);
        }
        if (boundary) parts.push(null);
    }
    visit(root);
    return parts;
}
// Separate adjacent blocks for shingling, but don't charge synthetic
// separators against the hidden character count from scanPage.
const wordsOf = parts => v3.norm(parts.map(s => s ?? ' ').join(''));
function measure(output) {
    const parts = visibleParts(output), text = wordsOf(parts);
    return { text, characters: v3.norm(parts.join('')).length, repeated: repeatedCharacters(text) };
}

class SelfCheck14Views extends SelfCheck13Views {
    get readPrompt() { return READ14_PROMPT; }
    get repetitionChecks() { return false; }
    get skipRevealed() { return this.repetitionChecks; }
    priceCue(value) { return priceCue(value); }
    redactCue(value) { return this.priceCue(value).text; }
    // Frozen outline.cjs calls cue for outlines, queries, baselines and previews.
    cue(value, budget) {
        if (!this.cueLength) return '';
        const limit = this.cueLength === 'full' ? budget.remaining : Math.min(this.cueLength, budget.remaining);
        const result = this.redactCue(value).slice(0, Math.max(0, limit));
        budget.remaining -= result.length;
        return result;
    }

    measures = new WeakMap();
    preview(rule) {
        // Reuse the gate output for two-page sites too. SelfCheckViews clears
        // the checks after this preview, including on a failed render.
        this.collectPreviewChecks = true;
        try { return super.preview(rule); }
        finally { this.measures = new WeakMap(); }
    }
    readingCheck(i, rule, rendered, output) {
        if (rendered === undefined) {
            try { output = v3.render(this.pages[i], rule); }
            catch { return { error: 'render-failed' }; }
            rendered = this.renderedText(output);
        }
        const check = super.readingCheck(i, rule, rendered);
        if (output && check.summary) {
            const stats = measure(output);
            if (this.repetitionChecks) check.summary.repeatedCharactersInOutput = stats.repeated;
            this.measures.set(check, stats);
        }
        return check;
    }

    // Compare the whole site's outputs with exactly one selector changed.
    // Probe once per distinct hint, even when every page suggests it.
    reviewFindings(rule, checks, findings, matches) {
        const cache = new Map(), current = this.pages.map((_, i) => this.measures.get(checks[i]));
        const baseline = i => current[i] ??= measure(v3.render(this.pages[i], rule));
        this.outsideRegions(rule, checks, findings, matches, baseline);
        if (!this.repetitionChecks) return;
        const probe = (selector, adding) => {
            if (cache.has(selector)) return cache.get(selector);
            const reveal = adding ? [...rule.reveal, selector] : rule.reveal.filter(s => s !== selector);
            let repeated = 0, characters = 0;
            for (const [i, doc] of this.pages.entries()) {
                if (!matches(selector)[i].length) continue;
                const before = baseline(i);
                const after = measure(v3.render(doc, { ...rule, reveal }));
                repeated += adding ? after.repeated - before.repeated : before.repeated - after.repeated;
                characters += after.characters - before.characters;
            }
            const delta = { repeated, characters };
            cache.set(selector, delta);
            return delta;
        };
        for (const selector of new Set(rule.reveal)) {
            const { repeated } = probe(selector, false);
            if (repeated >= REPEAT_LIMIT) findings.push({ kind: 'reveal-repeats-text', severity: 'fix', page: null,
                selector: redact(selector), characters: repeated, matches: matches(selector).map(nodes => nodes.length),
                advice: 'This reveal adds repeated characters. Drop it or use a narrower selector.' });
        }
        for (const f of findings) if (f.kind === 'hidden-in-region') {
            for (const item of f.items) if (item.advice === 'reveal') {
                // Only advise leaving it hidden when tested hints were dropped (replay 2026-12-18:
                // items that never had a hint were told they repeat shown text).
                const hinted = item.selectors.length;
                item.selectors = item.selectors.filter(({ selector }) => {
                    if (rule.reveal.includes(selector) || !matches(selector)) return false;
                    const delta = probe(selector, true);
                    return delta.repeated < REPEAT_LIMIT && delta.characters > 0 && delta.characters <= REVEAL_FACTOR * item.characters;
                });
                if (hinted && !item.selectors.length) item.advice = LEAVE_HIDDEN;
            }
            f.advice = f.items.some(item => item.advice === 'reveal') ?
                'Check the tested reveal hints for content. Exclude clutter.' : 'Follow the advice for each hidden block.';
        }
    }

    mergedRule(rule, findings) {
        // The inherited offer copies the entire reveal list verbatim.
        if (findings.some(f => f.kind === 'reveal-repeats-text')) return;
        return super.mergedRule(rule, findings);
    }

    outsideRegions(rule, checks, findings, matches, baseline) {
        const groups = new Map(), clutter = new Set(), clutterNodes = new Set();
        for (const i of this.pages.keys()) {
            const blocks = this.blockLists[i], map = this.maps[i];
            for (const b of blocks) if (this.labels[i][b.id]?.label === 'clutter') {
                clutter.add(b.sel);
                for (const node of this.nodesFor(i, b.id)) clutterNodes.add(node);
            }
            if (!checks[i].missing.length) continue;
            const skip = new Set([...rule.exclude, ...rule.regions.map(r => r.selector)].flatMap(s => matches(s)[i]));
            // A missing owner can have only a short heading. Include its
            // missing descendants, skipping regions already kept and widgets.
            const widgets = new Set();
            for (const [node, entry] of this.labelledNodes(i)) {
                if (entry.label === 'clutter' || entry.label === 'conflict') widgets.add(node);
            }
            const outside = node => {
                for (let child = node, up = node.parentElement; up; child = up, up = up.parentElement) {
                    if (skip.has(up) || hidden(up) || (closed(up) && child !== summary(up))) return '';
                }
                const text = wordsOf(visibleParts(node, n => skip.has(n) || widgets.has(n) || !map.allowed.has(n)));
                // An unselected duplicate of a retained block is not a loss.
                if (!text || baseline(i).text.includes(text)) return '';
                return text;
            };
            for (const entry of checks[i].missing) {
                const block = blocks.find(b => b.id === entry.block);
                if (block?.pos?.endsWith(' hidden')) continue;
                const nodes = this.nodesFor(i, entry.block);
                const selector = entry.sel || this.selectorHints(nodes[0])[0];
                if (!selector || !matches(selector)) continue;
                const text = nodes.map(outside).filter(Boolean).join(' ');
                if (!text) continue;
                if (!groups.has(selector)) groups.set(selector, new Map());
                const pages = groups.get(selector);
                pages.set(i, v3.norm((pages.get(i) || '') + ' ' + text));
            }
        }
        for (const [selector, byPage] of groups) {
            if (clutter.has(selector) || byPage.size < MIN_PAGES ||
                matches(selector).some(nodes => nodes.some(n => clutterNodes.has(n)))) continue;
            const pages = [...byPage].map(([i, text]) => ({ page: this.pageLabel(i), characters: text.length }));
            const characters = pages.reduce((n, p) => n + p.characters, 0);
            if (characters < MIN_CHARACTERS) continue;
            const cues = [...byPage.values()].map(text => this.priceCue(text)), price = cues.find(c => c.firstPrice >= 0);
            const start = price ? Math.max(0, price.firstPrice - 30) : 0;
            findings.push({ kind: 'content-outside-regions', severity: 'fix', page: null, characters, pages,
                selectors: [{ selector, matches: matches(selector).map(nodes => nodes.length) }],
                cue: (price || cues[0]).text.slice(start, start + 60), hasPrice: !!price,
                advice: (price ? 'This looks like a price. ' : '') + 'Add a region for this content or widen a region to include it.' });
        }
    }
}

module.exports = { SELFCHECK14_REPETITION_GUIDANCE, SelfCheck14Views, READ14_PROMPT, SELFCHECK14_GUIDANCE, repeatedCharacters };
