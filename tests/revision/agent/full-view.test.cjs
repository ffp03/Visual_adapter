'use strict';
// Q18 B (owner 2026-12-20) and its Codex review (2026-12-21): paired stamped / unstamped checks of the
// full page view. A rule with selectorView 'full' selects and renders everything except safety tags;
// a rule without it (every rule saved earlier) keeps the reader-filtered view. Form state never leaks.
const { test, afterEach } = require('node:test'), assert = require('node:assert/strict');
const v3 = require('../../../extension/procedure-v3.js');
const { Views } = require('../../../backend/agent/outline.cjs');
const { parseAction } = require('../../../backend/agent-fed/fed-loop.cjs');
const product = require('../../../backend/agent/loop.cjs');
const { FedViews } = require('../../../backend/agent-fed/fed-views.cjs');
const { doc, close, prose } = require('./helpers.cjs');
afterEach(close);

const page = (extra = '') => doc(`<main class="reading"><h1>Title</h1><p>${prose('Lead')}</p>`
    + `<footer class="notes"><p>Author notes for this article.</p><textarea>private draft words</textarea>`
    + `<select><option selected>Chosen variant</option></select><input id="memo"><output for="memo">mirrored draft</output>`
    + `<script>scriptsecret()</script></footer>${extra}</main>`
    + `<footer class="site"><p>Site footer links.</p></footer>`);
const rule = (extra = {}) => ({ schemaVersion: 3, name: 'Article',
    applicability: { hostname: 'example.test', anchors: [{ selector: 'main.reading', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.reading', multiple: false, required: true }], exclude: [], reveal: [],
    provenance: { model: 'scripted', inductionPages: 1, createdAt: '2026-12-21T00:00:00Z' }, ...extra });
const full = extra => rule({ ...extra, selectorView: 'full' });

test('a stamped rule delivers and measures footers inside its region; an unstamped rule keeps the reader view', () => {
    const d = page();
    const stamped = v3.render(d, full()), legacy = v3.render(d, rule());
    assert.match(v3.text(stamped), /Author notes for this article\./);
    assert.doesNotMatch(v3.text(legacy), /Author notes/);
    assert.ok(stamped.querySelector('[data-va-view="full"]') && !legacy.querySelector('[data-va-view]'));
    for (const output of [stamped, legacy]) {
        assert.doesNotMatch(output.innerHTML, /private draft|mirrored draft|scriptsecret|Site footer/);
        assert.equal(output.querySelector('option')?.textContent || '', '');
    }
    // A rule may also exclude what it keeps by default.
    assert.doesNotMatch(v3.text(v3.render(d, full({ exclude: ['footer.notes'] }))), /Author notes/);
});

test('the output-only check counts visible footer text a stamped rule delivers', () => {
    const d = page();
    const verdict = v3.gate([d], full({ regions: [{ role: 'body', selector: 'footer.notes', multiple: false, required: true }] }), { check: 'output' });
    assert.ok(!verdict.reasons.some(r => /output:empty/.test(r)), verdict.reasons.join());
    assert.ok(verdict.pages[0].textLength > 0);
});

test('anchors of a stamped rule are counted at induction as at use time', () => {
    const d = page('<footer class="site"><p>Second site footer.</p></footer>');
    const anchor = { applicability: { hostname: 'example.test', anchors: [{ selector: 'main.reading', min: 1, max: 1 }, { selector: 'footer.site', min: 1, max: 1 }] } };
    assert.ok(v3.gate([d], full(anchor)).reasons.some(r => r === 'p1:G1:anchor-count:footer.site'));
    assert.ok(!v3.gate([d], rule(anchor)).reasons.some(r => /anchor-count/.test(r)));
    assert.ok(v3.useTime(d, full(anchor)).reasons.some(r => /applicability:anchor-count:footer\.site/.test(r)));
});

test('agent views: full view shows footer text but never form state or scripts; the product loop view stays reader-filtered', () => {
    const d = page();
    // The base Views (product loop, runtime disclosure and layouts) default to the reader view; experiment classes opt in.
    const fullViews = new Views([d], { mode: 'P3', cueLength: 'full', fullView: true }), reader = new Views([d], { mode: 'P3', cueLength: 'full' });
    assert.equal(reader.fullView, false); assert.equal(new FedViews([d], { mode: 'P3' }).fullView, true);
    const json = JSON.stringify([fullViews.initial(), fullViews.query('footer'), fullViews.query('main')]);
    assert.match(json, /Author notes for this article/);
    for (const secret of ['private draft', 'mirrored draft', 'Chosen variant', 'scriptsecret']) assert.ok(!json.includes(secret), secret);
    assert.equal(fullViews.query('output')[0].count, 0);
    assert.equal(fullViews.query('footer.notes')[0].count, 1);
    assert.equal(reader.query('footer.notes')[0].count, 0);
    assert.ok(!JSON.stringify([reader.initial(), reader.query('main')]).includes('Author notes'));
});

test('parseAction stamps a copy and leaves the caller\'s rule unchanged', () => {
    const original = rule(), action = parseAction({ action: 'preview', rule: original });
    assert.equal(action.rule.selectorView, 'full');
    assert.equal(original.selectorView, undefined);
    assert.equal(parseAction(JSON.stringify({ action: 'submit', rule: rule() })).rule.selectorView, 'full');
});

test('the product parser drops any selectorView the agent supplies, on a copy', () => {
    const original = { ...rule(), selectorView: 'full' };
    const action = product.parseAction(JSON.stringify({ action: 'submit', rule: original }));
    assert.equal(Object.hasOwn(action.rule, 'selectorView'), false);
    const direct = product.parseAction({ action: 'preview', rule: original });
    assert.equal(Object.hasOwn(direct.rule, 'selectorView'), false); assert.equal(original.selectorView, 'full');
});

test('full-view repeat evidence counts footer text repeated across pages; reader views are unchanged', () => {
    const pages = ['Alpha', 'Beta'].map(s => doc(`<main class="reading"><h1>${s}</h1><p>${prose(s)}</p>`
        + `<footer class="notes"><p>Shared footer notice repeated on every article page.</p></footer></main>`));
    const repeatOf = views => views.query('footer.notes p').map(r => r.matches[0]?.repeat ?? null);
    assert.deepEqual(repeatOf(new Views(pages, { mode: 'P4', cueLength: 'full', fullView: true })), ['2/2', '2/2']);
    assert.deepEqual(new Views(pages, { mode: 'P4', cueLength: 'full' }).query('footer.notes p').map(r => r.count), [0, 0]);
});

test('a page-supplied view marker is stripped; only generated sections carry it', () => {
    const d = doc(`<main class="reading"><h1>Title</h1><p>${prose('Lead')}</p><section data-va-view="full"><footer><p>Hidden notes.</p></footer></section></main>`);
    const legacy = v3.render(d, rule());
    assert.ok(!legacy.querySelector('[data-va-view]'));
    assert.doesNotMatch(v3.text(legacy), /Hidden notes/);
});
