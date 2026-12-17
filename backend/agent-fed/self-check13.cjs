'use strict';
// 2026-12-17 (16d H2, owner Q2 A target: content-loss advice >= 80% right). Every
// exclude-removes-content finding returned in the 30 selfcheck12 runs was checked against the
// references: 0 of 7 flagged excludes removed reference-required text. The verdict counted all
// text under the excluded element whose owner block the reading called content, so it flagged
// pilcrow anchors and [edit] links nested in content headings (Python, Wikipedia) and a cart
// drawer that repeats the product title kept in the h1 (Keychron). The agent rightly ignored three
// of them, which also made 4/30 runs end with a 'fix' finding left.
// selfcheck13 = selfcheck12 with a content-loss count that keeps only text that would be lost:
//   - substantive text (two letters or digits in a row), not symbols;
//   - not a copy of content text that stays on the page outside the excluded elements;
//   - not repeated tiny controls (3+ matches on a page, each <= 12 characters, at most half of them
//     distinct or none with a letter).
// Free test on all 264 writer excludes (truth = reference required text found only inside the
// excluded elements on r1/r2): flags 7 -> 4 (1 real loss, 1 optional, 2 a footer copyright the
// reading called content); runs with a fix finding left at submit 4/30 -> 2/30. The readings
// still bound the accuracy: 8 of 9 real losses were text the readings called clutter or disputed.
const v3 = require('../../extension/procedure-v3.js');
const { redact } = require('../agent/outline.cjs');
const { SelfCheck12Views, READ12_PROMPT, SELFCHECK12_GUIDANCE } = require('./self-check12.cjs');

const READ13_PROMPT = READ12_PROMPT;
const SELFCHECK13_GUIDANCE = SELFCHECK12_GUIDANCE;
const norm = s => v3.norm(String(s).replace(/[​-‍⁠﻿]/g, ''));
const squash = s => norm(s).replace(/\s+/g, '').toLowerCase();
const SUBSTANTIVE = /[\p{L}\p{N}]{2,}/u;
const CONTENT = ['title', 'price', 'content'];
const TINY = 12, TINY_COUNT = 3, COPY_MIN = 8;

class SelfCheck13Views extends SelfCheck12Views {
    get readPrompt() { return READ13_PROMPT; }
    pageEvidence(i, selector) {
        const page = { page: this.pageLabel(i), content: 0, clutter: 0, unlabelled: 0, conflict: 0 };
        let matched;
        try { matched = new Set(v3.matches(this.pages[i], selector)); }
        catch { return page; }
        if (!matched.size) return page;
        const tops = [...matched].filter(n => { for (let up = n.parentElement; up; up = up.parentElement) if (matched.has(up)) return false; return true; });
        const map = this.maps[i];
        // Repeated tiny controls (anchors, edit links, counters) are not the document's text.
        // Their clutter still counts, so a clutter-only verdict is unchanged.
        // Controls repeat one label ([edit], Show Solution) or are counters; short exercises or terms
        // that all differ (Lamar's 23 maths problems in <summary>, dev-15) are text (replay 2026-12-17).
        const tiny = tops.map(n => squash(map.measure(n).text));
        const controls = tops.length >= TINY_COUNT && tiny.every(t => t.length <= TINY) &&
            (new Set(tiny).size <= Math.ceil(tops.length / 2) || tiny.every(t => !/\p{L}/u.test(t)));
        if (controls) page.controls = tops.length;
        // Document order, so the cue is the first content text as before.
        const index = this.indexPieces(i), inside = new Set();
        const walk = n => { inside.add(n); for (const c of n.children) walk(c); };
        tops.forEach(walk);
        let kept = '';
        for (const [parent, part] of index) if (!inside.has(parent) && CONTENT.includes(part.label)) kept += squash(part.text) + '\u0001';
        const votes = new Set();
        for (const node of inside) {
            const part = index.get(node);
            if (!part) continue;
            const text = norm(part.text);
            if (!text) continue;
            const label = CONTENT.includes(part.label) ? 'content' : part.label;
            if (label === 'content') {
                if (controls || !SUBSTANTIVE.test(text)) continue;
                const key = squash(text);
                if (key.length >= COPY_MIN && kept.includes(key)) continue;
            }
            page[label] += text.length;
            votes.add(part.vote);
            if (CONTENT.includes(part.vote) && !page.cue) page.cue = redact(text).slice(0, 60);
        }
        if (votes.size) page.label = [...votes].join('+');
        return page;
    }
    // A page where the selector matches only repeated controls (Lamar's 'Show Solution' toggles on
    // pages without exercises, dev-15 replay 2026-12-17) is no evidence against content loss on the
    // pages where the same element holds the exercises. Its clutter still counts for clutter-only.
    excludeVerdict(selector) {
        this.verdicts ??= new Map();
        if (this.verdicts.has(selector)) return this.verdicts.get(selector);
        const pages = this.pages.map((_, i) => this.pageEvidence(i, selector));
        const total = key => pages.reduce((n, p) => n + p[key], 0);
        const content = total('content'), clutter = total('clutter'), unlabelled = total('unlabelled'), conflict = total('conflict');
        const evidence = pages.filter(p => p.content + p.clutter >= 20 && !(p.controls && !p.content));
        const agreed = evidence.filter(p => p.content).length >= 2 && !evidence.some(p => p.clutter);
        const kind = !content && !conflict && clutter && unlabelled <= clutter ? 'clutter-only' : agreed ? 'removes-content' : 'mixed';
        const verdict = { kind, content, clutter, unlabelled, conflict, pages };
        this.verdicts.set(selector, verdict);
        return verdict;
    }
}

module.exports = { SelfCheck13Views, READ13_PROMPT, SELFCHECK13_GUIDANCE };
