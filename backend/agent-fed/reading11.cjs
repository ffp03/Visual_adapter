'use strict';
const { redact } = require('../agent/outline.cjs');
const { weak } = require('./read-views.cjs');
const { MAX_BLOCKS } = require('./judge-views.cjs');

const BLOCK = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DD|DETAILS|DIALOG|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FORM|HEADER|LI|MAIN|NAV|OL|P|PRE|SECTION|TABLE|UL)$/;
const WIDGET = /^(ASIDE|NAV|SECTION|FIGURE|FORM|DETAILS)$/;
const HEADING = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
const acceptable = s => s && s.length <= 300 && !/\p{Nd}|:(?:nth-|first-|last-|only-)/iu.test(s) && redact(s) === s;
const shortest = (a, b) => a.length - b.length;
const tag = n => n.tagName.toLowerCase();

// A single index per reading, shared by grouping, nested blocks and later
// clutter hints. Exactness is checked against the entire source document.
class Reading11 {
    constructor(views) {
        this.views = views;
        this.names = new Map();
        this.direct = new Map();
        this.matches = views.pages.map(() => new Map());
        this.headings = views.pages.map((doc, i) => {
            const map = views.maps[i];
            return new Set([...doc.body.querySelectorAll(HEADING)].filter(n => map.allowed.has(n))
                .map(n => map.measure(n).text).filter(Boolean));
        });
    }
    find(i, selector) {
        const cache = this.matches[i];
        if (!cache.has(selector)) {
            try { cache.set(selector, [...this.views.pages[i].querySelectorAll(selector)]); }
            catch { cache.set(selector, []); }
        }
        return cache.get(selector);
    }
    // Stable compounds only. Include attribute presence for data markers
    // whose values vary by page. Never expose a form value or a redacted cue.
    plain(node) {
        if (this.direct.has(node)) return this.direct.get(node);
        const choices = [this.views.signature(node), ...this.views.selectorHints(node)];
        for (const { name, value } of node.attributes) {
            if (!/^(data-[\w-]+|role|aria-label|id)$/.test(name)) continue;
            if (value) choices.push(tag(node) + '[' + name + '=' + JSON.stringify(value) + ']');
            if (name.startsWith('data-')) choices.push(tag(node) + '[' + name + ']');
        }
        // A heading tag itself contains a digit. Its id, class or attribute
        // can still be a valid standalone selector.
        const standalone = /\d/.test(tag(node)) ? choices.map(s => s?.slice(tag(node).length)) : choices;
        const names = [...new Set(standalone.filter(s => acceptable(s) && !weak(s)))];
        if (!names.length && node.tagName === 'BODY') names.push('body');
        this.direct.set(node, names);
        return names;
    }
    // Try qualifiers after the direct names. A child chain is bounded to
    // four steps and rooted in the nearest named ancestor.
    narrower(node) {
        const type = tag(node), names = this.plain(node), forms = new Set();
        const own = this.views.signature(node);
        if (own) for (const s of names) if (s.startsWith(type + '[') && !s.startsWith(type + '[class~=')) forms.add(own + s.slice(type.length));
        const targets = [type, ...names], path = [];
        let anchors = [];
        for (let up = node.parentElement; up; up = up.parentElement) {
            anchors = this.plain(up);
            if (!anchors.length && /^(MAIN|ARTICLE|BODY)$/.test(up.tagName)) anchors = [tag(up)];
            if (anchors.length) {
                if (path.length < 4) for (const anchor of anchors) for (const target of targets)
                    forms.add([anchor, ...path, target].join(' > '));
                break;
            }
            path.unshift(tag(up));
        }
        const children = new Set();
        for (const child of node.children) {
            for (const name of this.plain(child)) children.add(name);
            if (child.matches('a[href]')) children.add('a[href]');
            if (/^(PRE|CODE|BUTTON|IMG|TABLE|FORM|NAV|FIGURE|UL|OL)$/.test(child.tagName)) children.add(tag(child));
        }
        for (const child of children) {
            for (const target of names) forms.add(target + ':has(> ' + child + ')');
            for (const anchor of anchors) forms.add(anchor + ' ' + type + ':has(> ' + child + ')');
        }
        return [...forms].filter(acceptable).sort(shortest);
    }
    *exact(i, nodes, choices) {
        for (const s of choices) {
            const found = this.find(i, s);
            if (found.length !== nodes.length || !found.every((n, k) => n === nodes[k])) continue;
            const sel = this.views.shortestSelector(s);
            if (acceptable(sel)) yield sel;
        }
    }
    describe(i, nodes) {
        const node = nodes[0], plain = this.plain(node);
        const direct = [...this.exact(i, nodes, plain)].sort(shortest)[0];
        // Compound attribute qualifiers can also be shortened. Structural
        // forms are already sorted and shortestSelector leaves them intact.
        let sel = direct;
        if (!sel) for (const candidate of this.exact(i, nodes, this.narrower(node))) {
            if (!sel || candidate.length < sel.length) sel = candidate;
            if (candidate.includes(' > ') || candidate.includes(':has(')) break;
        }
        if (sel) {
            this.views.structuralSelectors.set(sel, true);
            return { sel };
        }
        const shared = plain.find(s => {
            const found = this.find(i, s);
            return found.length > nodes.length && nodes.every(n => found.includes(n));
        });
        return shared ? { sel: this.views.shortestSelector(shared), shared: true } : {};
    }
    widget(i, node, stats, selector) {
        if (stats.linkDensity >= 0.5 || WIDGET.test(node.tagName)) return true;
        const heading = node.firstElementChild;
        if (heading?.matches(HEADING)) {
            const text = this.views.maps[i].measure(heading).text;
            if (this.headings.some((set, j) => i !== j && set.has(text))) return true;
        }
        return this.views.pages.some((_, j) => j !== i && this.find(j, selector).some(other =>
            this.views.maps[j].allowed.has(other) && this.views.maps[j].measure(other).text !== stats.text));
    }
    extend(i, blocks, layout) {
        const v = this.views, map = v.maps[i], hosts = new Map();
        for (const b of blocks) {
            const nodes = v.nodesFor(i, b.id);
            delete b.sel;
            Object.assign(b, this.describe(i, nodes));
            for (const n of nodes) { hosts.set(n, b); this.names.set(n, b.sel); }
        }
        if (blocks.length >= MAX_BLOCKS) return;
        const candidates = [];
        const visit = (node, host, max) => {
            if (hosts.has(node) || !map.allowed.has(node)) return;
            if (BLOCK.test(node.tagName)) {
                const stats = map.measure(node);
                if (stats.characters < 20) return;
                if (stats.characters <= max) {
                    const { sel, shared } = this.describe(i, [node]);
                    if (sel && !shared && this.widget(i, node, stats, sel)) {
                        candidates.push({ node, host, sel, stats });
                        return; // Outermost qualifying box owns this subtree.
                    }
                }
            }
            for (const child of node.children) visit(child, host, max);
        };
        for (const [root, host] of hosts) {
            const max = Math.min(2000, map.measure(root).characters / 2);
            if (max >= 20) for (const child of root.children) visit(child, host, max);
        }
        const counts = new Map();
        candidates.sort((a, b) => b.stats.characters - a.stats.characters);
        for (const { node, host, sel, stats } of candidates) {
            if (blocks.length >= MAX_BLOCKS) break;
            if (counts.get(host) >= 8) continue;
            counts.set(host, (counts.get(host) || 0) + 1);
            this.names.set(node, sel);
            const pos = layout?.format(node);
            blocks.push({ id: v.blockId(i, node), tag: tag(node), characters: stats.characters,
                cue: v.redactCue(stats.text).slice(0, 80), sel, inside: [host.id], ...(pos ? { pos } : {}), flag: v.flagFor(i, node) || undefined });
        }
    }
}

module.exports = { Reading11 };
