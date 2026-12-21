'use strict';
// 2026-12-16, 16d self-check (owner decision 1A): the writer sees and owns the final rule.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { SYSTEM_PROMPT, runLoop } = require('../../../backend/agent-fed/fed-loop.cjs');
const { prepareReading } = require('../../../backend/agent-fed/read-views.cjs');
const { selfCheck, SelfCheckViews, SELFCHECK_GUIDANCE } = require('../../../backend/agent-fed/self-check.cjs');
// Q18 B (owner 2026-12-20): our loop code records on each parsed rule that the agent wrote it against the
// full page view (selectorView 'full'); everything else in the submitted rule is kept exactly.
const written = r => ({ ...r, selectorView: 'full' });

const options = { mode: 'P4', check: 'output' };
const region = selector => ({ role: 'body', selector, multiple: false, required: true });
const rule = (exclude = [], extra = {}) => ({ schemaVersion: 3, name: 'Guide',
    applicability: { hostname: 'shop.example', anchors: [{ selector: 'main.guide', min: 1, max: 1 }] },
    regions: [region('main.guide')], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: 2, createdAt: '2026-12-16T00:00:00Z' }, ...extra });
const note = 'This version supports a second monitor and a larger desk.';
const promo = 'Save on accessories when you order another monitor today.';
function site(extra = '', inline = '') {
    const pages = [1, 2].map(n => new JSDOM(`<!doctype html><body><main class="guide">
        <h1 class="headline">Guide ${n}</h1><span class="price">$15</span>
        <div class="story">${('<p>' + note + '</p>').repeat(10)}${inline}</div>
        ${typeof extra === 'function' ? extra(n) : extra}
    </main></body>`, { url: 'https://shop.example/' + n }).window.document);
    const views = new SelfCheckViews(pages, options);
    for (const i of pages.keys()) {
        const labels = {};
        for (const { id, tag, cue } of views.blockLists[i]) {
            if (cue.startsWith('Zoom')) continue;
            labels[id] = tag === 'h1' ? 'title' : cue === '$15' ? 'price' : cue.startsWith('Save') ? 'clutter' : 'content';
        }
        views.setLabels(i, labels);
    }
    return views;
}
function finding(views, r, kind) {
    const result = selfCheck(views, r);
    const entry = result.findings.find(f => f.kind === kind);
    assert.ok(entry, JSON.stringify(result));
    return entry;
}

test('unstable selectors have exact alternatives across both pages, even on rejected previews', () => {
    const v = site(n => `<section class="slot-1 offer shared">${promo}</section>${n === 2 ? '<section class="shared">More</section>' : ''}`);
    const f = finding(v, rule(['.slot-1']), 'unstable-selector');
    assert.deepEqual(f.alternatives, ['section[class~="offer"]']);
    assert.equal(f.severity, 'fix');
    const bad = v.preview(rule(['.slot-1'], { regions: [region('main > ul')] }));
    assert.equal(bad.accepted, false);
    assert.deepEqual(bad.selfCheck.counts, { 'render-failed': 2, 'unstable-selector': 2 });
    assert.equal(bad.selfCheck.findings.find(x => x.field === 'region').severity, 'check');
    assert.match(bad.selfCheck.findings.find(x => x.kind === 'render-failed').reason, /region-count/);
});

test('excludes count inline losses and whole blocks once inside regions', () => {
    const v = site('', `<span class="version"><b class="version">${note}</b></span>`);
    const f = finding(v, rule(['.version']), 'exclude-removes-content');
    assert.equal(f.selector, '.version');
    assert.equal(f.severity, 'fix');
    assert.deepEqual(f.pages.map(p => [p.removed, p.content]), [[note.length, note.length], [note.length, note.length]]);
    assert.equal(finding(v, rule(['.price']), 'exclude-removes-content').severity, 'check');
});

test('clutter suggestions reject a selector covering content on just one page', () => {
    const v = site(n => `<section class="shared offer">${promo}</section>${n === 2 ? '<section class="shared">Useful facts</section>' : ''}`);
    const f = finding(v, rule(), 'clutter-kept');
    assert.equal(f.severity, 'fix');
    assert.ok(f.safeExcludes.some(h => h.selector === 'section[class~="offer"]'));
    for (const h of f.safeExcludes) {
        assert.deepEqual(h.matches, [1, 1]);
        assert.ok(v.clutterOnly(h.selector));
    }
    const unsafe = site(n => `<section class="shared">${n === 1 ? promo : note}</section>`);
    assert.equal(finding(unsafe, rule(), 'clutter-kept').severity, 'check');
});

test('unread text groups short controls without form values, noise or exclusions', () => {
    // Q18 B (owner 2026-12-20): under the full view a footer inside the region renders and is the
    // agent's to keep or exclude, so its text counts as unread output; safety tags (style) never do.
    const v = site('<div class="magnify"><span>Zoom</span><button>Order</button><style>.x{}</style><footer>Links</footer><i class="skip">Skip</i></div>');
    const f = finding(v, rule(['.skip'], { selectorView: 'full' }), 'unread-output');
    assert.equal(f.cue, 'ZoomLinks');
    assert.equal(f.characters, 9);
    assert.deepEqual(f.selectors, [{ selector: 'div[class~="magnify"]', matches: [1, 1] }]);
});

test('hidden content suggests revealing only the outermost widget and skips summary text', () => {
    const v = site(`<details class="specs"><summary>Dimensions</summary><p hidden>${note}</p></details>`);
    const f = finding(v, rule(), 'hidden-in-region');
    // 2026-12-16: one advisory finding per page, never a fix (the scorer keeps hidden text).
    assert.equal(f.severity, 'check');
    assert.equal(f.count, 1);
    assert.equal(f.items[0].readingLabel, 'content');
    assert.equal(f.items[0].cue, note);
    assert.equal(f.items[0].advice, 'reveal');
    assert.equal(f.items[0].unrevealedContent, true);
    assert.equal(f.items[0].selectors[0].selector, 'details[class~="specs"]');
    assert.equal(selfCheck(v, rule()).fix, 0);
    assert.equal(finding(v, rule([], { reveal: ['.specs'] }), 'hidden-in-region').items[0].unrevealedContent, false);
    for (const attr of ['hidden', 'aria-hidden="true"', 'style="display: none"', 'style="visibility:hidden"']) {
        const other = site(`<aside class="offer" ${attr}>${promo}</aside>`);
        const entry = finding(other, rule(), 'hidden-in-region');
        assert.equal(entry.severity, 'check');
        assert.match(entry.items[0].advice, /exclude/);
    }
});

test('empty widgets avoid selectors shared with content', () => {
    const v = site(n => `<div class="related shared"></div>${n === 2 ? '<div class="shared">Useful facts</div>' : ''}`);
    const f = finding(v, rule(), 'empty-widget');
    assert.equal(f.severity, 'fix');
    assert.ok(f.selectors.some(s => s.selector === 'div[class~="related"]'));
    assert.ok(f.selectors.every(s => s.matches.join() === '1,1'));
    assert.equal(selfCheck(v, rule(['.related'])).fix, 0);
});

test('slot shuffle detects content loss, restores exact HTML and scores only once', () => {
    const v = site(`<section class="slot-1   facts">${note}</section><section class="slot-2  offer">${promo}</section>`);
    const html = () => v.pages.map(d => d.body.innerHTML), before = html();
    let calls = 0;
    const score = v.score.bind(v);
    v.score = r => { calls++; return score(r); };
    const f = finding(v, rule(['.slot-2']), 'altered-copy');
    assert.equal(calls, 1);
    assert.equal(f.reason, 'slot-shuffle');
    assert.deepEqual(f.selectors, ['.slot-2']);
    assert.ok(f.after.contentKeptShare < f.before.contentKeptShare);
    assert.deepEqual(html(), before);
});

test('a required single anonymous paragraph fails on a repeating copy', () => {
    const v = site(`<section class="intro"><p>${note}</p></section>`);
    const f = finding(v, rule([], { regions: [region('.intro p')] }), 'altered-copy');
    assert.equal(f.reason, 'repeating-region');
    assert.equal(f.severity, 'fix');
    assert.deepEqual(f.selectors, ['.intro p']);
    assert.match(f.advice, /multiple:true/);
});

test('missing title and price have reading cues and selectors', () => {
    const v = site(), r = rule([], { regions: [region('.story')] });
    for (const [kind, text, name] of [['missing-title', 'Guide 1', 'headline'], ['missing-price', '$15', 'price']]) {
        const f = finding(v, r, kind);
        assert.equal(f.cue, text);
        assert.ok(f.selectors[0].selector.includes(name));
        assert.equal(f.severity, 'fix');
    }
});

test('bounded redacted diagnostics, clean submit and shared refusal budget', () => {
    const v = site('<div class="related"></div>');
    assert.equal(v.synthesize, undefined);
    assert.equal(v.trialData(null).selfCheckAtSubmit, null);
    assert.deepEqual(selfCheck(v, rule(['.related'])), { findings: [], counts: {}, fix: 0 });
    assert.equal(v.reviewSubmit(rule(['.related'])), null);
    assert.deepEqual(v.reviewSubmit(rule()).reasons, ['self-check:2']);
    assert.equal(v.reviewSubmit(rule([], { provenance: { ...rule().provenance, model: 'other' } })), null);
    assert.ok(v.reviewSubmit(rule(['.flex'])).reasons.includes('fragile-exclude:1'));
    assert.equal(v.reviewSubmit(rule(['.price'])), null);
    const many = selfCheck(v, rule(Array.from({ length: 25 }, (_, k) => '.slot-' + (123456 + k))));
    assert.ok(many.findings.length <= 14 && JSON.stringify(many).length <= 6000);
    assert.ok(!JSON.stringify(many).includes('123456'));
    assert.ok(SELFCHECK_GUIDANCE.length < 1800);
});

test('scripted loop shows findings, refuses once and keeps the exact submitted rule without synthesis', async () => {
    const pages = site(`<section class="offer">${promo}</section>`).pages;
    const labels = { b1: 'title', b2: 'price', b3: 'content', b4: 'clutter' };
    const submitted = rule(), requests = [];
    const replies = [{ labels }, { labels }, { action: 'preview', rule: submitted },
        { action: 'submit', rule: submitted }, { action: 'submit', rule: submitted }];
    const runner = { provider: 'scripted', async generate() { return { content: JSON.stringify(replies.shift()) }; } };
    const ledger = { async run(r, messages) { requests.push(JSON.parse(messages.at(-1).content)); return r.generate(); }, outcome() {} };
    const result = await runLoop({ ...options, pages, runner, ledger, viewsClass: SelfCheckViews,
        prepare: prepareReading, systemPrompt: SYSTEM_PROMPT + SELFCHECK_GUIDANCE });
    assert.equal(result.accepted, true);
    assert.deepEqual(result.history.map(h => h.action), ['reading', 'reading', 'preview', 'submit', 'submit']);
    assert.equal(requests[3].response.selfCheck.fix, 2);
    assert.equal(result.history[3].outcome, 'reading-refused');
    assert.ok(result.history[3].reasons.includes('p1:surplus:1'));
    assert.match(requests[4].response.submitRefused, /Self-check found 2/);
    assert.deepEqual(result.selfCheckAtSubmit, requests[4].response.selfCheck);
    assert.deepEqual(result.rule, written(submitted));
});

test('safe excludes come from a child of the clutter block or a named data attribute (detection test 2026-12-16)', () => {
    // DFRobot: the reading block is an unnamed section; the stable name sits on its child.
    const v = site(`<section><div class="product-reward-points">${promo}</div></section>`);
    const f = finding(v, rule(), 'clutter-kept');
    assert.ok(f.safeExcludes.some(s => s.selector === 'div[class~="product-reward-points"]'), JSON.stringify(f));
    assert.equal(f.severity, 'fix');
    // Guardian: hashed classes, but data-component names the widget.
    const g = site(`<section class="dcr-abc"><div data-component="most-viewed">${promo}</div></section>`);
    assert.ok(finding(g, rule(), 'clutter-kept').safeExcludes.some(s => s.selector === 'div[data-component="most-viewed"]'));
});
