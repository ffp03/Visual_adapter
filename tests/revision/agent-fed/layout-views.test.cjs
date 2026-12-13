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
