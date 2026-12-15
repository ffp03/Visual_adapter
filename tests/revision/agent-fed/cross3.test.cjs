'use strict';
// 2026-12-15 (16d cross3): weak selectors (utility, generic, bare tags) are never added by tighten or
// repair and the writer's are stripped in synthesis; an empty or cut-off reply is asked again once.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { SYSTEM_PROMPT, runLoop } = require('../../../backend/agent-fed/fed-loop.cjs');
const { Cross3Views, Cross2Views, weak, SYNTH2_GUIDANCE, prepareReading } = require('../../../backend/agent-fed/read-views.cjs');

const options = { mode: 'P4', check: 'output' };
function product(n) {
    const first = '<p class="first">This sensor measures distances with a narrow infrared laser.</p>';
    const last = '<p class="last">Connect the signal pin to the input on the controller board.</p>';
    return new JSDOM(`<!doctype html><body><main class="product">
        <h1>Sensor ${n}</h1><span class="price">$1${n}.95</span>
        <div class="description">${first.repeat(6)}${last.repeat(4)}</div>
        <section class="related-products">You may also like these other sensors. Contact shop@example.com.</section>
    </main></body>`, { url: 'https://shop.example/product/' + n });
}
const pages = () => [1, 2].map(n => product(n).window.document);
const rule = (...exclude) => ({ schemaVersion: 3, name: 'Product', applicability: { hostname: 'shop.example', anchors: [{ selector: 'main.product', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.product', multiple: false, required: true }], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: 2, createdAt: '2026-12-15T00:00:00Z' } });
const labels = { b1: 'title', b2: 'price', b3: 'content', b4: 'clutter' };

test('weak selectors: utility (with responsive prefixes), generic names and bare tags under a container', () => {
    const weakOnes = ['div[class~="md:items-start"]', 'div[class~="flex"][class~="flex-col"][class~="md:flex-row"]', 'div[class~="lg:border-b"][class~="lg:bg-white"]',
        'div.mb-md', 'div.section', 'div.location', 'section#product-overview ul', 'main.flex > section', 'ul.row', '.md\\:flex-row',
        'section[class~="items-center"]:has(div[class~="mt-6"])', 'div > p', 'aside, div.wrapper'];
    const strong = ['h2#sotd + div', 'aside', 'devsite-toc', 'section[id^="ComponentSectionProductComparison"]', 'div[class*="Links-styles__LinksContainerStyled"]',
        '.alert.alert-warning', 'div.sub-header:has(+ ul.row)', 'details.wpt-tests-block', 'div[data-component="tag-list-block"]', 'p#toc-nav', 'section.related-products',
        'section:has(#External_links)', 'section:has(> h2[id="See_also"])', 'hr', 'div[class~="not-prose"]'];
    assert.deepEqual(weakOnes.filter(s => !weak(s)), []);
    assert.deepEqual(strong.filter(s => weak(s)), []);
});

test('cross3 hooks refuse weak hints; cross2 keeps its earlier behaviour', () => {
    const c3 = new Cross3Views(pages(), options), c2 = new Cross2Views(pages(), options);
    assert.deepEqual([c3.repairHintOk('div.mb-md'), c3.narrowHintOk('div[class~="md:items-start"]'), c3.unstableExclude('main.product > section')], [false, false, true]);
    assert.deepEqual([c2.repairHintOk('div.mb-md'), c2.narrowHintOk('div[class~="md:items-start"]'), c2.unstableExclude('main.product > section')], [true, true, false]);
    assert.equal(c3.repairHintOk('section.related-products'), true);
});

test('cross3 synthesis drops the writer\'s bare-tag exclude and repairs with the widget\'s own class', () => {
    const views = new Cross3Views(pages(), options);
    for (const i of [0, 1]) views.setLabels(i, labels);
    const result = views.synthesize(rule('main.product > section'));
    assert.ok(result);
    assert.deepEqual(result.rule.exclude, ['section[class~="related-products"]']);
    assert.equal(result.notes.chosen, 'submitted-stable');
});

function scripted(replies, extra = {}) {
    const requests = [];
    const runner = { provider: 'scripted', async generate() {
        const reply = replies.shift();
        if (reply instanceof Error) throw reply;
        return { content: JSON.stringify(reply), usage: { prompt_tokens: 10, completion_tokens: 4, prompt_cache_hit_tokens: 2 }, costEstimate: 0.125 };
    } };
    const ledger = {
        async run(r, messages, metadata) { requests.push({ messages, metadata }); return { ...await r.generate(messages), ledgerId: requests.length }; },
        outcome() {},
    };
    const run = () => runLoop({ ...options, pages: pages(), runner, ledger, maxTurns: 3, viewsClass: Cross3Views,
        systemPrompt: SYSTEM_PROMPT + SYNTH2_GUIDANCE, prepare: prepareReading, site: 'shop.example', ...extra });
    return { run, requests };
}
const incomplete = () => Error('provider-incomplete-action');
const outputLimit = () => Object.assign(Error('provider-output-limit'), { code: 'output-limit' });

test('an empty reply is asked again once with a short-reply note; the retry spends a request, not a turn', async () => {
    const { run, requests } = scripted([{ labels }, { labels }, incomplete(), { action: 'submit', rule: rule('section.related-products') }], { retryIncomplete: true });
    const result = await run();
    assert.equal(result.accepted, true);
    assert.equal(result.turns, 1);
    assert.equal(result.accounting.requests, 4);
    assert.deepEqual(requests.map(r => r.metadata.turn), ['reading-p1', 'reading-p2', 1, '1-retry']);
    assert.match(requests[3].messages.at(-1).content, /empty or cut off/);
    assert.equal(requests[3].messages.length, requests[2].messages.length + 1);
    assert.deepEqual(result.history.find(h => h.outcome === 'retried'), { turn: 1, outcome: 'retried', reason: 'provider-incomplete-action' });
});

test('a reading cut off at the output limit is retried too; a second failure ends the run', async () => {
    const ok = scripted([{ labels }, outputLimit(), { labels }, { action: 'submit', rule: rule('section.related-products') }], { retryIncomplete: true });
    assert.equal((await ok.run()).accepted, true);
    assert.deepEqual(ok.requests.map(r => r.metadata.turn), ['reading-p1', 'reading-p2', 'reading-p2-retry', 1]);
    const twice = scripted([{ labels }, { labels }, incomplete(), incomplete()], { retryIncomplete: true });
    const failed = await twice.run();
    assert.equal(failed.accepted, false);
    assert.equal(twice.requests.length, 4);
});

test('without retryIncomplete (earlier arms) an empty reply still ends the run at once', async () => {
    const { run, requests } = scripted([{ labels }, { labels }, incomplete()]);
    const result = await run();
    assert.equal(result.accepted, false);
    assert.equal(result.reason, 'provider-error');
    assert.equal(requests.length, 3);
});
