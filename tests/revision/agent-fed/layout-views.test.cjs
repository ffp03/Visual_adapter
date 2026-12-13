'use strict';
// Milestone 16b layout arm: screenshot blocks are matched to elements and shown on outline lines.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { LayoutViews, LAYOUT_GUIDANCE, matchLayout, column } = require('../../../backend/agent-fed/layout-views.cjs');

const prose = n => `<p>Paragraph ${n} describes the sensor in detail, with its range, interface and power needs.</p>`;
function page(n) {
    return new JSDOM(`<!doctype html><body><nav class="side"><a>Home</a> <a>Sensors</a> <a>Motors</a></nav><main class="product-page"><h1>Distance Sensor ${n}</h1>
      <div class="desc">${prose(n)}${prose(n + 1)}</div></main><section class="related"><h2>You may also like</h2><a>Other sensor</a></section></body>`, { url: 'https://shop.example/p' + n }).window.document;
}
const blocks = n => [
    { kind: 'navigation menu', text: 'Home Sensors Motors', page_bbox: [0, 100, 300, 600] },
    { kind: 'page title', text: `Distance Sensor ${n}`, page_bbox: [340, 100, 1000, 160] },
    { kind: 'main text', text: `Paragraph ${n} describes the sensor`, page_bbox: [340, 180, 1000, 400] },
    { kind: 'related items', text: 'You may also like', page_bbox: [0, 900, 1280, 1300] },
];

test('blocks match the deepest element holding their words; boxes carry up to ancestors', () => {
    const doc = page(1), { layout, matched } = matchLayout(doc, blocks(1));
    assert.equal(matched, 4);
    assert.deepEqual(layout.get(doc.querySelector('h1')).box, [340, 100, 1000, 160]);
    assert.deepEqual(layout.get(doc.querySelector('main')).box, [340, 100, 1000, 400]);
    assert.equal(column(layout.get(doc.querySelector('nav')).box), 'left');
    assert.equal(column(layout.get(doc.querySelector('main')).box), 'main');
    assert.equal(column(layout.get(doc.querySelector('section.related')).box), 'full');
});

test('outline lines and the first message carry the layout; guidance mentions columns', () => {
    const views = new LayoutViews([page(1), page(2)], { mode: 'P4', cueLength: 60, check: 'output', layouts: [{ blocks: blocks(1), height: 1300 }, { blocks: blocks(2), height: 1300 }] });
    const first = views.initial()[0];
    assert.match(first.outline, /main\.product-page .* at=340,100,660,300 col=main/);
    assert.match(first.outline, /h1 .* col=main seen="page title"/);
    assert.match(first.layout.pageMap, /col=full related items/);
    assert.equal(first.layout.matchedBlocks, 4);
    assert.match(LAYOUT_GUIDANCE, /main column/);
    const q = views.query('main.product-page')[0].matches[0];
    assert.equal(q.col, 'main');
});

test('pages without layout still produce an outline (at=-)', () => {
    const views = new LayoutViews([page(1), page(2)], { mode: 'P4', cueLength: 60, check: 'output', layouts: [] });
    assert.match(views.initial()[0].outline, /at=-/);
});

test('hidden copies are never matched; cut-off quotes still match; out-of-order repeats are skipped', () => {
    const doc = new JSDOM(`<!doctype html><body><header><div class="menu" hidden><a>Keychron Q1 QMK Custom Mechanical Keyboard</a></div><p class="promo">Free shipping on all orders</p></header>
      <main><nav class="crumbs">Home Keychron Q1 QMK Custom Mechanical Keyboard</nav><h1>Keychron Q1 QMK Custom Mechanical Keyboard</h1><p class="ship">Free shipping on all orders</p><p>Spec list</p></main></body>`).window.document;
    const { layout, matched, skipped } = matchLayout(doc, [
        { kind: 'breadcrumb', text: 'Home > Keychron Q1 QMK Custom Mechanical Ke...', page_bbox: [80, 120, 380, 140] },
        { kind: 'page title', text: 'Keychron Q1 QMK Custom Mechanical Keyboard', page_bbox: [360, 2280, 880, 2340] },
        { kind: 'other', text: 'Spec list', page_bbox: [60, 2400, 400, 2440] },
        { kind: 'advert', text: 'Free shipping on all orders', page_bbox: [0, 0, 1280, 30] },
    ]);
    assert.ok(!layout.has(doc.querySelector('.menu')));
    assert.deepEqual(layout.get(doc.querySelector('nav.crumbs')).box, [80, 120, 380, 140]);
    assert.deepEqual(layout.get(doc.querySelector('h1')).box, [360, 2280, 880, 2340]);
    // The banner text comes before the previous match and is not unique: left unmatched.
    assert.ok(!layout.has(doc.querySelector('p.promo')) && !layout.get(doc.querySelector('p.ship'))?.seen?.length);
    assert.equal(matched, 3); assert.equal(skipped, 1);
});

test('blocks below the 16,384 px screenshot limit are dropped (the capture repeats the page top there)', () => {
    const { visibleBlocks, SHOT_LIMIT } = require('../../../backend/agent-fed/layout-views.cjs');
    const kept = visibleBlocks([{ text: 'a', page_bbox: [0, 0, 10, 10] }, { text: 'b', page_bbox: [0, 16300, 10, 16500] }, { text: 'a', page_bbox: [0, 16391, 10, 16409] }]);
    assert.equal(kept.length, 2); assert.equal(kept[1].page_bbox[3], SHOT_LIMIT);
});

test('a text read 3 or more times on a page is dropped (invented on blank slices)', () => {
    const { visibleBlocks } = require('../../../backend/agent-fed/layout-views.cjs');
    const same = y => ({ text: 'The 2024 season is here', page_bbox: [0, y, 10, y + 10] });
    assert.equal(visibleBlocks([same(100), same(200), same(300), { text: 'Real title', page_bbox: [0, 0, 10, 10] }]).length, 1);
});

test('an out-of-order unique match does not pull later blocks back into the header', () => {
    const doc = new JSDOM(`<!doctype html><body><header><div class="region">Select region</div><ul class="mega"><li><p class="t">Keychron Q1 Version 2</p></li></ul></header>
      <main><div class="specs">Spec list here</div><h2 class="t2">Keychron Q1 Version 2</h2></main></body>`).window.document;
    const { layout } = matchLayout(doc, [
        { kind: 'main text', text: 'Spec list here', page_bbox: [690, 150, 1200, 450] },
        { kind: 'other', text: 'Select region', page_bbox: [60, 940, 190, 960] },
        { kind: 'page title', text: 'Keychron Q1 Version 2', page_bbox: [360, 2280, 880, 2340] },
    ]);
    assert.ok(layout.get(doc.querySelector('h2.t2'))?.seen.includes('page title'));
    assert.ok(!layout.has(doc.querySelector('p.t')));
});
