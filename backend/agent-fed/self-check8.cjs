'use strict';
const v3 = require('../../extension/procedure-v3.js');
const { SelfCheck7Views, READ7_PROMPT, SELFCHECK7_GUIDANCE } = require('./self-check7.cjs');

const READ8_PROMPT = READ7_PROMPT;
const SELFCHECK8_GUIDANCE = SELFCHECK7_GUIDANCE +
    '\nmergedRule lists excludes you used before that removed only clutter plus safe widget excludes; submit it (or a rule that keeps them) unless one is wrong.';

const widgetFix = f => f.severity === 'fix' && f.kind === 'clutter-kept' && f.safeExcludes?.length;
const excludes = rule => Array.isArray(rule?.exclude) ? rule.exclude.filter(s => typeof s === 'string') : [];
const characters = text => v3.norm(text.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')).length;
function within(node, matches) {
    for (let n = node; n; n = n.parentElement) if (matches.has(n)) return true;
    return false;
}

class SelfCheck8Views extends SelfCheck7Views {
    get readPrompt() { return READ8_PROMPT; }
    // A shared selector can name both the abstract and the status on one page.
    get reconcileReadings() { return undefined; }
    checkedRules = [];

    preview(rule) {
        const response = super.preview(rule);
        this.checkedRules.push(rule);
        return response;
    }

    reviewPreviewedSubmit(rule, response) {
        const check = response.selfCheck;
        if (!check?.findings?.some(f => widgetFix(f) || (f.severity === 'fix' && f.kind === 'dropped-exclude'))) return null;
        // Replay this rule's own findings. Another preview may have contributed
        // more safe excludes since then, so refresh just the offer.
        const mergedRule = this.mergedRule(rule, check.findings);
        this.checkedRules.push(rule);
        this.lastExcludes = [...new Set(excludes(rule))];
        return { ...response, selfCheck: { ...check, mergedRule } };
    }

    previouslyRemovedClutter(selector) {
        // Use the dropped-exclude test across all pages, including earlier
        // rules that failed the gate. Keep the original, unredacted selector.
        const hits = this.pages.flatMap((_, i) => this.covered(i, selector));
        if (!hits.some(h => h.label === 'clutter' && h.characters) ||
            hits.some(h => ['content', 'title', 'price'].includes(h.label) && h.characters)) return false;
        // covered sees whole blocks. Guard partial matches inside prose too,
        // without vetoing a match on an empty placeholder on another page.
        for (const [i, doc] of this.pages.entries()) {
            let matched;
            try { matched = new Set(v3.matches(doc, selector)); } catch { return false; }
            if (!matched.size) continue;
            const { labels, pieces } = this.ownedText(i);
            for (const [node, parts] of pieces) if (labels.get(node).label !== 'clutter' &&
                parts.some(p => within(p.parent, matched) && characters(p.text))) return false;
        }
        return true;
    }

    mergedRule(rule, findings) {
        if (!Array.isArray(rule?.exclude)) return;
        const current = new Set(rule.exclude), added = new Set();
        for (const selector of new Set(this.checkedRules.flatMap(excludes))) {
            if (!current.has(selector) && this.previouslyRemovedClutter(selector)) added.add(selector);
        }
        for (const f of findings) if (widgetFix(f)) for (const { selector } of f.safeExcludes) {
            if (!current.has(selector) && !added.has(selector) && this.clutterOnly(selector)) added.add(selector);
        }
        if (!added.size) return;
        const selectorsAdded = [...added];
        return { selectorsAdded, clutterCharactersRemoved: this.removedCharacters(rule, selectorsAdded),
            rule: { ...rule, exclude: [...rule.exclude, ...selectorsAdded] } };
    }

    // Count only newly excluded text in the current regions. Several hints
    // can match the same widget, or different parts of one labelled block.
    removedCharacters(rule, added) {
        let total = 0;
        for (const [i, doc] of this.pages.entries()) {
            const matches = list => new Set(list.flatMap(s => {
                try { return v3.matches(doc, s); } catch { return []; }
            }));
            const regions = matches(Array.isArray(rule.regions) ? rule.regions.map(r => r?.selector) : []);
            const before = matches(excludes(rule)), extra = matches(added);
            const removed = ({ parent }) => within(parent, extra) && within(parent, regions) && !within(parent, before);
            const { labels, pieces } = this.ownedText(i);
            for (const [node, parts] of pieces) if (labels.get(node).label === 'clutter') {
                const text = parts.filter(removed).map(p => p.text).join('');
                total += characters(text);
            }
        }
        return total;
    }
}

module.exports = { SelfCheck8Views, READ8_PROMPT, SELFCHECK8_GUIDANCE };
