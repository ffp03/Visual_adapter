'use strict';
// Milestone 16b, layout arm (owner's choice 2026-12-13: "d should be prioritize", then "a"):
// the fed agent also sees where each block sits on the page as a person sees it. The layout
// comes from the saved capture screenshot (1280 px wide), read offline by the lab Qwen vision
// model into blocks (kind, first words, box); here each block is matched to the source element
// whose text holds its first words, and boxes are carried up to ancestors. Outline lines then
// carry at=x,y,w,h, col and seen; the first message carries a short page map. No reference
// text is used; DeepSeek stays the agent. Frozen v6 files are not modified.
const { FedViews, FED_GUIDANCE } = require('./fed-views.cjs');
const { redact } = require('../agent/outline.cjs');

const PAGE_WIDTH = 1280, FOLD = 900, MAP_LINES = 45, MAP_CHARACTERS = 3500;
const key = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[​-‍⁠﻿]/g, '')
    .replace(/[^\p{L}\p{N}$€£¥%.]+/gu, ' ').replace(/\s+/g, ' ').trim();

function column([x1, , x2]) {
    if (x2 - x1 >= 0.7 * PAGE_WIDTH) return 'full';
    if (x2 <= 0.35 * PAGE_WIDTH) return 'left';
    if (x1 >= 0.65 * PAGE_WIDTH) return 'right';
    return 'main';
}
const union = (a, b) => a ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : b.slice();

// Match screenshot blocks to elements of one page. Returns Map(node -> {box, seen}) where box is
// the union of the node's own and its descendants' matched blocks.
function matchLayout(doc, blocks) {
    const elements = [...doc.body.querySelectorAll('*')].filter(n => !n.closest('script,style,noscript,template'));
    const texts = new Map(elements.map(n => [n, key(n.textContent)]));
    const own = new Map(), used = new Set();
    let matched = 0, last = null;
    const FOLLOWING = 4;
    for (const b of blocks) {
        const q = key(b.text).split(' ').slice(0, 8).join(' ');
        if (q.length < 4 || !Array.isArray(b.page_bbox)) continue;
        // Candidates: unused elements whose text holds the quote, reduced to the deepest ones.
        const holding = elements.filter(n => !used.has(n) && texts.get(n).includes(q));
        const deepest = holding.filter(n => !holding.some(m => m !== n && n.contains(m)));
        if (!deepest.length) continue;
        // Blocks come top to bottom, which mostly follows document order: prefer the first
        // candidate after the previous match and outside every matched block (a breadcrumb's
        // last item repeats the title; the h1 comes after the breadcrumb).
        const after = n => !last || (!last.contains(n) && !!(last.compareDocumentPosition(n) & FOLLOWING));
        const outside = n => ![...used].some(u => u.contains(n));
        const best = deepest.find(n => after(n) && outside(n)) || deepest.find(after) || deepest[0];
        used.add(best); matched++; last = best;
        const entry = own.get(best) || { box: null, seen: [] };
        entry.box = union(entry.box, b.page_bbox); entry.seen.push(String(b.kind || '').slice(0, 40));
        own.set(best, entry);
    }
    const layout = new Map();
    for (const [node, entry] of own) {
        layout.set(node, { box: entry.box, seen: entry.seen });
        for (let up = node.parentElement; up; up = up.parentElement) {
            const e = layout.get(up) || { box: null, seen: [] };
            e.box = union(e.box, entry.box); layout.set(up, e);
        }
    }
    return { layout, matched, blocks: blocks.length };
}

function pageMap(blocks) {
    const lines = []; let used = 0;
    for (const b of blocks) {
        if (!Array.isArray(b.page_bbox)) continue;
        const [x1, y1, x2, y2] = b.page_bbox;
        const line = `y=${y1}-${y2} x=${x1}-${x2} col=${column(b.page_bbox)} ${String(b.kind || '').slice(0, 30)}` + (b.text ? ' ' + JSON.stringify(redact(String(b.text)).slice(0, 40)) : '');
        if (lines.length >= MAP_LINES || used + line.length > MAP_CHARACTERS) { lines.push('[page map truncated]'); break; }
        lines.push(line); used += line.length + 1;
    }
    return lines.join('\n');
}

class LayoutViews extends FedViews {
    constructor(pages, options = {}) {
        super(pages, options);
        const layouts = options.layouts || [];
        this.layoutInfo = pages.map((doc, i) => {
            const blocks = (layouts[i] && layouts[i].blocks) || [];
            const m = matchLayout(doc, blocks);
            return { ...m, height: layouts[i]?.height || null, map: pageMap(blocks) };
        });
    }
    summary(page, node, budget) {
        const result = super.summary(page, node, budget);
        const l = this.layoutInfo[page]?.layout.get(node);
        if (l && l.box) {
            const [x1, y1, x2, y2] = l.box;
            result.at = `${x1},${y1},${x2 - x1},${y2 - y1}`; result.col = column(l.box);
            if (l.seen.length) result.seen = l.seen.slice(0, 2).join('+');
        }
        return result;
    }
    // Same as Views.outline, plus at/col/seen on lines that have a box.
    outline(page = 1, node, depth = 2, maxCharacters = 8000, cueBudget) {
        if (!Number.isInteger(page) || page < 1 || page > this.pages.length) throw Error('invalid-page');
        if (!Number.isInteger(depth) || depth < 0 || depth > 20) throw Error('invalid-outline-depth');
        const index = page - 1, map = this.maps[index], root = node ? map.nodes.get(node) : this.pages[index].body;
        if (!root || !map.allowed.has(root)) throw Error('unknown-node');
        const lines = [], budget = cueBudget || { remaining: 12000 }; let used = 0, truncated = false;
        const walk = (current, level) => {
            if (truncated || !map.allowed.has(current)) return;
            const s = this.summary(index, current, budget);
            const line = '  '.repeat(level) + `[${s.id}] ${s.descriptor} children=${s.children} text=${s.textLength} links=${s.linkDensity}`
                + ` sidebar=${s.sidebar}` + (this.mode === 'P4' ? ` repeat=${s.repeat || '-'}` : '')
                + (s.at ? ` at=${s.at} col=${s.col}` : ' at=-') + (s.seen ? ` seen=${JSON.stringify(s.seen)}` : '')
                + (s.cue ? ' ' + JSON.stringify(s.cue) : '') + (level === depth && s.children ? ' [collapsed]' : '');
            if (used + line.length + 1 > maxCharacters - 24) { truncated = true; return; }
            lines.push(line); used += line.length + 1;
            if (level < depth) for (const child of current.children) walk(child, level + 1);
        };
        walk(root, 0);
        if (truncated) lines.push('[outline truncated]');
        return { page, root: map.ids.get(root), outline: lines.join('\n'), truncated };
    }
    initial() {
        return super.initial().map((p, i) => ({ ...p, layout: { pageHeight: this.layoutInfo[i].height, matchedBlocks: this.layoutInfo[i].matched,
            screenshotBlocks: this.layoutInfo[i].blocks, pageMap: this.layoutInfo[i].map } }));
    }
}

const LAYOUT_GUIDANCE = `
LAYOUT. These pages were also seen as a person sees them (a 1280 px wide screenshot read by a vision model). Outline and query lines carry at=x,y,width,height in page pixels, col (left, main, right or full width) and seen (what the block looked like); at=- means the block was not matched to the screenshot (often hidden, tiny or image-only). Each initial page has layout.pageMap: the visible blocks top to bottom. Use it: the content a reader came for sits in the main column near the top: the title, then on products the price and buy area, then the description, specifications or article text. Full-width header and footer bands, left or right side columns, and grids of cards below the content (related, recommended, recently viewed, more topics) are usually clutter. Prefer regions whose box covers the main-column content without the side columns or bands; when one container also spans a side column or a band, choose narrower regions or exclude the side part. Positions can be off by a block or two; confirm with outline and preview.`;

module.exports = { LayoutViews, LAYOUT_GUIDANCE, matchLayout, pageMap, column, FED_GUIDANCE };
