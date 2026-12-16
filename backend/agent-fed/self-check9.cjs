'use strict';
const v3 = require('../../extension/procedure-v3.js');
const { weak } = require('./read-views.cjs');
const { SelfCheck8Views, READ8_PROMPT, SELFCHECK8_GUIDANCE } = require('./self-check8.cjs');

const READ9_PROMPT = READ8_PROMPT;
const SELFCHECK9_GUIDANCE = SELFCHECK8_GUIDANCE +
    '\nover-specific-selector means drop the extra classes; use the shorter selector given.';

const volatile = name => weak('.' + name) || /^(?:show|active|open)$|^(?:is|has|sc)-|\d|_[a-z]{2,3}$/i.test(name)
    || (/^[a-zA-Z]{5,12}$/.test(name) && /[A-Z].*[A-Z]/.test(name));

// Tokenize just one compound. Leave combinators, escapes and pseudo-classes
// alone, and never interpret dots or spaces inside an attribute as CSS tokens.
function shortestSelector(selector, pages) {
    if (typeof selector !== 'string' || !pages.length || selector.length > 300) return selector;
    const tag = /^[a-z][\w-]*/i.exec(selector)?.[0] || '';
    const rest = selector.slice(tag.length);
    const parts = rest.match(/[.#][\w-]+|\[(?:[^\]"'\\]|"[^"\\]*"|'[^'\\]*')*\]/g);
    if (!parts || parts.join('') !== rest) return selector;
    const classes = [];
    for (const [i, part] of parts.entries()) {
        const name = part.startsWith('.') ? part.slice(1) : /^\[class~=["']([\w-]+)["']\]$/.exec(part)?.[1];
        if (name) classes.push({ i, name, first: volatile(name) });
    }
    if (!classes.length && (!tag || tag.includes('-'))) return selector;
    let original;
    try { original = pages.map(doc => doc.querySelectorAll(selector)); }
    catch { return selector; }
    const same = candidate => candidate && pages.every((doc, i) => {
        const before = original[i];
        let after;
        try { after = doc.querySelectorAll(candidate); } catch { return false; }
        if (after.length !== before.length) return false;
        for (let k = 0; k < before.length; k++) if (after[k] !== before[k]) return false;
        return true;
    });
    for (const { i, name } of classes.sort((a, b) => b.first - a.first || b.name.length - a.name.length)) {
        const saved = parts[i];
        parts[i] = '';
        if (same(tag + parts.join(''))) continue;
        // The frozen outline also spells a class as [class~="..."].
        parts[i] = '.' + name;
        if (saved !== parts[i] && !same(tag + parts.join(''))) parts[i] = saved;
    }
    const tail = parts.join('');
    return tag && !tag.includes('-') && same(tail) ? tail : tag + tail;
}

function disclosureButton(node) {
    return node.tagName === 'BUTTON' && (node.hasAttribute('aria-expanded') || node.hasAttribute('aria-controls')
        || !!node.closest('h1,h2,h3,h4,h5,h6,summary,dt'));
}

// Source nodes use the frozen view's noise filter. Rendered fragments have
// already passed through v3.clean, which preserves button children but no values.
function readingText(root, allowed, includeButton = disclosureButton) {
    const parts = [];
    function walk(node) {
        if (allowed && !allowed.has(node)) return;
        if (/^(INPUT|TEXTAREA|SELECT|OPTION)$/.test(node.tagName) || (node.tagName === 'BUTTON' && !includeButton(node))) return;
        for (let child = node.firstChild; child; child = child.nextSibling) {
            if (child.nodeType === 3) parts.push(child.nodeValue);
            else if (child.nodeType === 1) walk(child);
        }
    }
    walk(root);
    return v3.norm(parts.join(''));
}

function within(node, roots) {
    for (let n = node; n; n = n.parentElement) if (roots.has(n)) return true;
    return false;
}

class SelfCheck9Views extends SelfCheck8Views {
    get readPrompt() { return READ9_PROMPT; }
    disclosureButton(node) { return disclosureButton(node); }
    renderedText(output) { return readingText(output); }

    // withBlocks calls segment before it builds the reading. Only remeasure
    // the affected subtrees and their ancestors, without another page clone.
    segment(i, ...args) {
        const map = this.maps[i], affected = new Set(), cache = new Map(), measure = map.measure;
        for (const button of this.pages[i].body.querySelectorAll('button')) {
            if (!map.allowed.has(button) || !this.disclosureButton(button) || button.closest('input,textarea,select,option')) continue;
            for (let n = button; n && !affected.has(n); n = n.parentElement) affected.add(n);
            for (const n of button.querySelectorAll('*')) affected.add(n);
        }
        if (affected.size) map.measure = node => {
            if (!affected.has(node)) return measure(node);
            if (!cache.has(node)) {
                const text = readingText(node, map.allowed, this.disclosureButton), characters = text.length;
                const links = [...node.querySelectorAll('a[href]')].reduce((n, a) => n + readingText(a, map.allowed, this.disclosureButton).length, 0);
                cache.set(node, { text, characters, linkDensity: !characters ? 0 : node.matches('a[href]') ? 1 : Math.min(1, links / characters),
                    repeat: this.mode === 'P4' && characters >= 20 ? this.inventories[0].repeatTexts.get(text) || 1 : null });
            }
            return cache.get(node);
        };
        return super.segment(i, ...args);
    }

    constructor(pages, options) {
        super(pages, options);
        // Group records bypass readingSelector. Preserve the signatures used
        // for group detection, then shorten the names shown to both agents.
        for (const blocks of this.blockLists) for (const b of blocks) if (b.count) b.sel = this.shortestSelector(b.sel);
    }
    readingSelector(node) {
        return this.shortestSelector(super.readingSelector(node));
    }
    shortestSelector(selector) {
        this.shortNames ??= new Map();
        if (!this.shortNames.has(selector)) this.shortNames.set(selector, shortestSelector(selector, this.pages));
        return this.shortNames.get(selector);
    }

    mergedRule(rule, findings) {
        const offer = super.mergedRule(rule, findings);
        if (!offer) return;
        const exclude = [...new Set(rule.exclude.map(s => this.shortestSelector(s)))];
        const candidates = [...new Set(offer.selectorsAdded.map(s => this.shortestSelector(s)))];
        const matches = selector => this.pages.flatMap(doc => {
            try { return v3.matches(doc, selector); } catch { return []; }
        });
        const covered = new Set(exclude.flatMap(matches));
        const regions = new Set(Array.isArray(rule.regions) ? rule.regions.flatMap(r => matches(r?.selector)) : []);
        const ranked = [], byNode = new Map();
        for (const selector of candidates) {
            const nodes = matches(selector).filter(n => !within(n, covered));
            if (!nodes.length) continue;
            const item = { selector, nodes, characters: 0, depth: Infinity };
            ranked.push(item);
            for (const node of nodes) {
                if (!byNode.has(node)) byNode.set(node, []);
                byNode.get(node).push(item);
                let depth = 0;
                for (let n = node; n; n = n.parentElement) depth++;
                item.depth = Math.min(item.depth, depth);
            }
        }
        // Rank all candidates in one walk over the owned clutter. Count a
        // text piece once per candidate even if it matches nested wrappers.
        for (const i of this.pages.keys()) {
            const { labels, pieces } = this.ownedText(i);
            for (const [owner, parts] of pieces) {
                if (labels.get(owner).label !== 'clutter') continue;
                const texts = new Map();
                for (const { parent, text } of parts) {
                    if (!within(parent, regions) || within(parent, covered)) continue;
                    const hits = new Set();
                    for (let n = parent; n; n = n.parentElement) for (const item of byNode.get(n) || []) hits.add(item);
                    for (const item of hits) texts.set(item, (texts.get(item) || '') + text);
                }
                for (const [item, text] of texts) item.characters += v3.norm(text.replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')).length;
            }
        }
        // An outer widget and its only child can carry exactly the same text.
        ranked.sort((a, b) => b.characters - a.characters || a.depth - b.depth || a.selector.length - b.selector.length);
        const selectorsAdded = [];
        for (const { selector, nodes } of ranked) {
            if (nodes.every(n => within(n, covered))) continue;
            selectorsAdded.push(selector);
            for (const node of nodes) covered.add(node);
            if (selectorsAdded.length === 12) break;
        }
        if (!selectorsAdded.length) return;
        return { selectorsAdded, clutterCharactersRemoved: this.removedCharacters(rule, selectorsAdded),
            rule: { ...rule, exclude: [...exclude, ...selectorsAdded] } };
    }
}

module.exports = { SelfCheck9Views, READ9_PROMPT, SELFCHECK9_GUIDANCE, shortestSelector };
