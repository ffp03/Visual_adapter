'use strict';
// Milestone 16b (2026-12-12, owner's choice "a"): the rule-writing agent is fed two kinds of
// reference-free evidence in every preview, and decides per site what to do with them:
//  1. cleanupCheck.flagged: blocks in its own rendered output that the generic clean-up
//     (extension/cleanup-v1.js, flag mode) would remove, each with a plain reason and observed
//     source selectors. The agent excludes the ones that are clutter on this site and keeps
//     the ones that are content.
//  2. cleanupCheck.essentials: the page's first h1 and the price shown near it on the source
//     page: is each in the output, and does the output start with the title and show the
//     price right after it (product pages put name and price before the description)?
// No reference text is used. The frozen Views (backend/agent/outline.cjs) is not modified.
const v3 = require('../../extension/procedure-v3.js');
const Cleanup = require('../../extension/cleanup-v1.js');
const { Views, redact } = require('../agent/outline.cjs');

const REASONS = {
    hidden: 'hidden copy of text that is also shown',
    placeholders: 'embed or consent notice (content not loaded)',
    widgets: 'widget text (cart, wishlist, share, quantity, zoom ...)',
    marked: 'class or id marks it as share bar, menu, ad, newsletter or consent box',
    related: 'section under a related/recommended/you may also like heading',
    duplicates: 'repeats text already shown earlier in the output',
};
const norm = s => String(s || '').normalize('NFKC').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
const MAX_FLAGS = 15, PRICE_WINDOW = 3000;

class FedViews extends Views {
    static defaultFullView = true; // Q18 B: experiment views use the full page view
    // The page's first nonempty h1 (the gate's G2 uses the same one) and the first short
    // price-like element after it, within PRICE_WINDOW characters of text.
    essentialsSource(index) {
        if (!this.essentialsCache) this.essentialsCache = new Map();
        if (this.essentialsCache.has(index)) return this.essentialsCache.get(index);
        const doc = this.pages[index];
        const h1 = [...doc.querySelectorAll('h1')].find(h => norm(h.textContent));
        let price = null;
        if (h1) {
            const walker = doc.createTreeWalker(doc.body, 4);
            let after = false, seen = 0;
            for (let t = walker.nextNode(); t && !price; t = walker.nextNode()) {
                if (!after) { after = !h1.contains(t) && !!(h1.compareDocumentPosition(t) & 4); if (!after) continue; }
                const value = norm(t.nodeValue); seen += value.length;
                if (seen > PRICE_WINDOW) break;
                if (!/\d/.test(value) || t.parentElement?.closest('script,style,noscript,[hidden],[aria-hidden="true"]')) continue;
                for (let up = t.parentElement, i = 0; up && up !== doc.body && i < 4; up = up.parentElement, i++) {
                    const text = norm(up.textContent);
                    // A labelled price table with bare amounts (Pololu: "Price break Unit price (US$)
                    // 1 30.32 5 28.50 25 26.79").
                    if (text.length <= 160 && /\bprice\b/i.test(text) && /\d[.,]\d{2}\b/.test(text)) { price = { node: up, text }; break; }
                    if (text.length > 60) continue;
                    // Mostly the price itself ("$12.50", "Price: $9.95", "1 $9.95"), not a sentence
                    // that mentions money ("Free shipping in USA over $75").
                    if (Cleanup.PRICE.test(text) && text.replace(Cleanup.PRICE, '').replace(/[\s:|/()-]/g, '').length <= 12) { price = { node: up, text }; break; }
                }
            }
        }
        const result = { title: h1 ? norm(h1.textContent) : null, price };
        this.essentialsCache.set(index, result);
        return result;
    }
    // Map a flagged output element to the source element it was rendered from: same tag, same
    // id/class and the same text; the first unused match in document order.
    sourceFor(index, node, used) {
        const map = this.maps[index], text = norm(node.textContent), tag = node.tagName;
        const want = (node.id || '') + '|' + (node.getAttribute('class') || '');
        let fallback = null;
        for (const candidate of this.pages[index].body.getElementsByTagName(tag)) {
            if (used.has(candidate) || !map.allowed.has(candidate) || norm(candidate.textContent) !== text) continue;
            if ((candidate.id || '') + '|' + (candidate.getAttribute('class') || '') === want) return candidate;
            fallback = fallback || candidate;
        }
        return fallback;
    }
    // Selector hints for a node, or for its nearest short ancestor that has some (a price span
    // often has no class or id of its own).
    hintsFor(node, maxCharacters = 300) {
        for (let up = node, depth = 0; up && up.tagName !== 'BODY' && depth < 4; up = up.parentElement, depth++) {
            if (depth && norm(up.textContent).length > maxCharacters) break;
            // Only selectors precise enough to exclude safely: generic utility classes (Tailwind
            // div.flex on Logitech) match hundreds of elements.
            const doc = up.ownerDocument, hints = this.selectorHints(up).map(selector => ({ selector, matchesOnPage: v3.matches(doc, selector).length }))
                .filter(h => h.matchesOnPage >= 1 && h.matchesOnPage <= 5).slice(0, 2);
            if (hints.length) return { selectors: hints.map(h => ({ selector: redact(h.selector), matchesOnPage: h.matchesOnPage })), ...(depth ? { ancestor: depth } : {}) };
        }
        return { selectors: [], note: 'no precise selector; expand the node with outline' };
    }
    cleanupCheck(index, rule, budget) {
        let output;
        try { output = v3.render(this.pages[index], rule); } catch (error) { return { error: 'render-failed' }; }
        const outputText = norm(output.textContent), used = new Set();
        const flagged = Cleanup.flag(output).filter(f => f.chars >= 8 && f.node)
            .sort((a, b) => b.chars - a.chars).slice(0, MAX_FLAGS).map(f => {
                const source = this.sourceFor(index, f.node, used);
                if (source) used.add(source);
                return { reason: REASONS[f.part], characters: f.chars, node: source ? this.maps[index].ids.get(source) || null : null,
                    ...(source ? this.hintsFor(source, Math.max(300, f.chars * 1.5)) : { selectors: [] }), cue: this.cue(f.fullText, budget) };
            });
        const { title, price } = this.essentialsSource(index);
        const at = value => value ? outputText.indexOf(value) : -1;
        const titleAt = at(title), priceAt = price ? at(price.text) : -1;
        const essentials = {
            title: title === null ? null : { cue: this.cue(title, budget), inOutput: titleAt >= 0, charactersBeforeTitle: titleAt >= 0 ? titleAt : null },
            price: price === null ? null : { cue: this.cue(price.text, budget), inOutput: priceAt >= 0,
                charactersBetweenTitleAndPrice: titleAt >= 0 && priceAt >= 0 ? priceAt - titleAt - title.length : null,
                node: this.maps[index].ids.get(price.node) || null, ...this.hintsFor(price.node, 200) },
        };
        return { flagged, flaggedCount: flagged.length, essentials };
    }
    preview(rule) {
        const result = super.preview(rule);
        if (Array.isArray(result.pages)) result.pages.forEach((page, i) => { page.cleanupCheck = this.cleanupCheck(i, rule, { remaining: 3000 }); });
        return result;
    }
}

// Appended to the frozen v6 prompt (iteration 10) for the fed arm only.
const FED_GUIDANCE = `
CLEANUP CHECK. Every preview page also has cleanupCheck, computed from your rendered output and the source page (no reference answers):
- flagged: blocks in your output that a generic clean-up would remove, each with a reason (hidden copy, embed/consent notice, widget text, share/menu/ad/newsletter class, related/recommended section, repeated text), source selectors (each with matchesOnPage; prefer ones matching only the flagged block) and a text cue. A flag without a precise selector can still be handled by excluding a precise container found with outline/query, or by choosing narrower regions. Judge each one for THIS site: if it is clutter (it usually is), add an observed selector for it, or for the smallest container holding only such clutter, to exclude; the rule then removes it on every page of the site. If it is real content of this page type (a product's own description, a data table, an FAQ), keep it. Never exclude the title, the price or the main prose.
- essentials: the page's first h1 and the price-like text nearest after it on the source page. The title must be in the output and should start it (charactersBeforeTitle near 0). On a product page the price must be in the output and come right after the title, before the description (charactersBetweenTitleAndPrice small): declare a title region first and a price region second when needed, using the given selectors after checking them with query. A price-like text on a non-product page (an article mentioning money) is not a product price; ignore it there.
Fix missing essentials and clear clutter flags before submitting; a later preview shows whether the flags are gone.`;

module.exports = { FedViews, FED_GUIDANCE, REASONS };
