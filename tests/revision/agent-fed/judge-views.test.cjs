'use strict';
// Milestone 16b block-judging arm: page blocks, expansion, listing, and the judge action parser.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { JudgeViews, JUDGE_PROMPT } = require('../../../backend/agent-fed/judge-views.cjs');
const { parseJudge } = require('../../../backend/agent-fed/judge-loop.cjs');

const prose = n => `<p>Paragraph ${n} describes the sensor in detail, with its range, interface, mounting holes and power needs for small robots.</p>`;
const cards = n => Array.from({ length: 6 }, (_, i) => `<li class="card"><a href="/p${i}">Other sensor ${n}-${i} with a long product name for the grid</a> $${i}.99</li>`).join('');
function page(n) {
    return new JSDOM(`<!doctype html><body><header class="top"><a href="/">Shop home</a> <a href="/cart">Cart</a></header>
      <main class="product-page"><div class="buy-box"><h1>Distance Sensor ${n}</h1><span class="price">$1${n}.95</span>
      <div class="addons"><h3>Frequently bought together</h3><a href="/a">Cable ${n} with a long description of the cable</a> $3.99 <a href="/b">Mount ${n} for the sensor and more text</a> $2.49</div></div>
      <div class="desc">${Array.from({ length: 6 }, (_, i) => prose(n * 10 + i)).join('')}</div></main>
      <section class="related"><h2>You may also like</h2><ul>${cards(n)}</ul></section><div class="skip sr-only">Skip to content</div></body>`, { url: 'https://shop.example/p' + n }).window.document;
}
const views = () => new JudgeViews([page(1), page(2)], { mode: 'P4', cueLength: 60, check: 'output', layouts: [] });

test('blocks partition the visible text; prose stays one block; large mixed containers are cut', () => {
    const v = views(), lines = v.listing(1).split('\n');
    const total = v.maps[0].measure(v.pages[0].body).characters;
    const sum = v.blocks(0).reduce((s, n) => s + v.maps[0].measure(n).characters, 0);
    assert.ok(sum <= total && sum >= 0.9 * total, `blocks cover the text (${sum}/${total})`);
    assert.ok(v.blocks(0).some(n => n.matches('div.desc')), 'description prose is one block');
    assert.ok(v.blocks(0).some(n => n.matches('section.related') || n.closest('section.related')), 'related grid is listed');
    assert.ok(!v.blocks(0).some(n => n.matches('main')), 'main is cut into parts');
    assert.ok(lines.every(l => /^\s*b\d+ /.test(l)));
    assert.ok(lines.some(l => / unseen/.test(l)), 'no layout given: blocks are unseen');
    assert.ok(lines.some(l => / hidden/.test(l) && /Skip to content/.test(l)), 'screen-reader-only block marked hidden');
});

test('expand cuts a block into its parts with new ids; unknown ids throw', () => {
    const v = views();
    const box = v.blocks(0).find(n => n.matches('div.buy-box'));
    assert.ok(box, 'buy box is one block before expansion');
    const id = v.blockState[0].ids.get(box);
    const r = v.expand(1, id);
    assert.equal(r.expanded, true);
    assert.ok(r.into.length >= 3);
    assert.ok(!v.blocks(0).includes(box));
    assert.ok(v.blocks(0).some(n => n.matches('div.addons')));
    assert.throws(() => v.expand(1, 'b999'), /unknown-block/);
});

test('page 2 is withheld in the first message; the prompt describes the judge action', () => {
    const init = views().initialJudge();
    assert.match(init[0].blockList, /b1 /);
    assert.match(init[1].blockList, /withheld/);
    assert.match(JUDGE_PROMPT, /"action":"judge"/);
});

test('parseJudge accepts labels, expand and submit, rejects anything else', () => {
    const a = parseJudge({ content: '{"action":"judge","labels":{"p1":{"b3":"clutter","b4":"title"}},"expand":{"p1":["b9"]},"submit":false}' });
    assert.deepEqual(a.labels, { p1: { b3: 'clutter', b4: 'title' } });
    assert.deepEqual(a.expand, { p1: ['b9'] });
    assert.equal(a.submit, false);
    assert.equal(parseJudge('```json\n{"action":"judge","submit":true}\n```').submit, true);
    assert.throws(() => parseJudge('{"action":"preview","rule":{}}'), /invalid-action/);
    assert.throws(() => parseJudge('{"action":"judge","labels":{"p1":{"b3":"maybe"}}}'), /invalid-label/);
    assert.throws(() => parseJudge('{"action":"judge","labels":{"p3":{}}}'), /invalid-labels/);
    assert.throws(() => parseJudge('{"action":"judge","extra":1}'), /invalid-action-fields/);
});

test('expand descends through single-child wrappers; keptBlocks marks KEEP, DROP and PART from structure', () => {
    const doc = n => new JSDOM(`<!doctype html><body><main class="page"><div class="row"><div class="col"><h1>Book ${n}</h1><p class="price">$1${n}.00</p>
      <div class="alert">Warning! This is a demo website, prices are made up for testing.</div></div></div>
      <div class="desc"><p>${'A long description of the book and what it is about. '.repeat(14)}</p></div></main><nav class="crumbs"><a href="/">Home</a> Book ${n}</nav></body>`,
      { url: 'https://books.example/b' + n }).window.document;
    const v = new JudgeViews([doc(1), doc(2)], { mode: 'P4', cueLength: 60, check: 'output', layouts: [] });
    const row = v.blocks(0).find(n => n.matches('div.row'));
    assert.ok(row, 'row is one block');
    const r = v.expand(1, v.blockState[0].ids.get(row));
    assert.equal(r.expanded, true);
    assert.equal(r.into.length, 3, 'h1, price and alert');
    const rule = { schemaVersion: 3, name: 't', applicability: { hostname: 'books.example', anchors: [{ selector: 'main.page', min: 1, max: 1 }] },
        regions: [{ role: 'body', selector: 'main.page', multiple: false, required: true }], exclude: ['.alert'], reveal: [], provenance: { model: 'x', inductionPages: 2, createdAt: '2026-12-13T00:00:00Z' } };
    const k1 = v.keptBlocks(0, rule).kept, k2 = v.keptBlocks(1, rule).kept;
    const at = (k, i, sel) => k.get(v.blocks(i).find(n => n.matches(sel)));
    assert.equal(at(k1, 0, 'div.alert'), 'DROP');
    assert.equal(at(k1, 0, 'h1'), 'KEEP');
    assert.equal(at(k2, 1, 'div.row'), 'PART', 'unexpanded row on page 2 loses only its alert');
    assert.equal(at(k2, 1, 'nav.crumbs') || 'DROP', 'DROP', 'breadcrumb repeating the title text is still DROP');
});
