'use strict';
// Milestone 16b: the fed preview (cleanup flags + essentials) and the fed runner's spending guard.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('os'), fs = require('fs'), path = require('path');
const { JSDOM } = require('jsdom');
const { Views } = require('../../../backend/agent/outline.cjs');
const { FedViews, FED_GUIDANCE } = require('../../../backend/agent-fed/fed-views.cjs');
const { FedLedger, APPROVED } = require('../../../backend/agent-fed/fed-run.cjs');

const prose = n => `<p>Paragraph ${n} describes the sensor in detail, with its range, interface, power needs and the example code that ships with it.</p>`;
function page(n) {
    return new JSDOM(`<!doctype html><body><main class="product-page"><div class="desc">${prose(n)}${prose(n + 1)}${prose(n + 2)}</div>
      <div class="head"><h1>Distance Sensor ${n}</h1><div class="product-price"><span>$12.5${n}</span></div>
      <div class="actions"><button id="add-btn">Add to Cart</button><div class="share-bar"><a>Share</a> <a>Email</a></div></div></div></main></body>`, { url: 'https://shop.example/p' + n }).window.document;
}
const rule = (exclude = []) => ({ schemaVersion: 3, name: 'P', applicability: { hostname: 'shop.example', anchors: [{ selector: 'main.product-page', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.product-page', multiple: false, required: true }], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: 2, createdAt: '2026-12-12T00:00:00Z' } });

test('fed preview flags widgets with precise selectors and reports title position and price', () => {
    const views = new FedViews([page(1), page(2)], { mode: 'P4', cueLength: 60, check: 'output' });
    const check = views.preview(rule()).pages[0].cleanupCheck;
    assert.ok(check.flagged.some(f => /widget/.test(f.reason) && f.selectors.some(s => s.selector.includes('add-btn'))));
    assert.ok(check.flagged.every(f => f.selectors.every(s => s.matchesOnPage <= 5)));
    assert.equal(check.essentials.title.inOutput, true);
    assert.ok(check.essentials.title.charactersBeforeTitle > 200, 'description comes before the title');
    assert.equal(check.essentials.price.inOutput, true);
    assert.ok(check.essentials.price.selectors.some(s => s.selector.includes('product-price')));
});
test('fed preview reports a price the rule excluded; the frozen preview is unchanged', () => {
    const views = new FedViews([page(1), page(2)], { mode: 'P4', cueLength: 60, check: 'output' });
    assert.equal(views.preview(rule(['.product-price'])).pages[0].cleanupCheck.essentials.price.inOutput, false);
    const frozen = new Views([page(1), page(2)], { mode: 'P4', cueLength: 60, check: 'output' }).preview(rule());
    assert.equal(frozen.pages[0].cleanupCheck, undefined);
    assert.match(FED_GUIDANCE, /CLEANUP CHECK/);
});
test('a sentence mentioning money is not a product price; a labelled price table is', () => {
    const doc = h => new JSDOM(`<!doctype html><body><main id="m"><h1>Motor driver</h1>${h}${prose(1)}</main></body>`, { url: 'https://shop.example/x' }).window.document;
    const essentials = html => new FedViews([doc(html), doc(html)], { mode: 'P4', cueLength: 60, check: 'output' }).essentialsSource(0).price;
    assert.equal(essentials('<p class="ship">Free shipping in USA over $75</p>'), null);
    const table = essentials('<table class="pricing"><tr><th>Price break</th><th>Unit price (US$)</th></tr><tr><td>1</td><td>30.32</td></tr></table>');
    assert.ok(table && /30\.32/.test(table.text));
});
test('fed ledger: caps are the approved ones and only induction pages may be sent', async () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'fed-ledger-'));
    const ledger = new FedLedger({ split: 'dev', siteId: 'dev-02', label: 'P4-fed', experiment: 'test', directory });
    assert.deepEqual(ledger.limits, { dollars: APPROVED.dollars, requests: APPROVED.requests, dev: APPROVED.dev });
    assert.equal(APPROVED.requests - 2057, 300 + 80 + 750 + 300 + 700 + 350 + 200 + 200 + 500 + 550 + 100); // 2026-12-21 Q21 B: +100 dev full-view trial; 2026-12-17 Q5 A: +550 eval selfcheck13; 2026-12-16 Q1 A: +500 reading12 + selfcheck12; 2026-12-14: reading-check trial, the owner's nine literature attempts; 2026-12-15: cross2 on the 40 eval sites; 2026-12-16: +350 selfcheck6 tuning run
    assert.equal(APPROVED.dollars, 13.82); // 2026-12-21 Q22 A: $0.25 hard cap over $13.577 spent; Q21 B: $0.30 over $13.30 ($14 total cap unchanged)
    await assert.rejects(ledger.run({ provider: 'scripted', generate: async () => ({}) }, [], { pageIds: ['dev-02-p3'] }), /induction-scope/);
});
