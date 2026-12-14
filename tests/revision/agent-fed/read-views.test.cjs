'use strict';
// 2026-12-14: offline first readings and feedback on a revised rule.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { JSDOM } = require('jsdom');
const { BudgetError, hash } = require('../../../backend/agent/ledger.cjs');
const { SYSTEM_PROMPT, runLoop } = require('../../../backend/agent-fed/fed-loop.cjs');
const { Cross2Views, CrossViews, Synth3Views, utility, Synth2Views, READ3_PROMPT, SynthViews, fragile, ReadViews, Read2Views, READ_GUIDANCE, READ_PROMPT, READ2_PROMPT, prepareReading } = require('../../../backend/agent-fed/read-views.cjs');
const { runSite, FedRegistry } = require('../../../backend/agent-fed/fed-run.cjs');

const options = { mode: 'P4', check: 'output' };
const labels = { b1: 'title', b2: 'price', b3: 'content', b4: 'clutter' };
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
    provenance: { model: 'scripted', inductionPages: 2, createdAt: '2026-12-14T00:00:00Z' } });

test('a missing price and surplus related products have source selectors, then both clear', () => {
    const views = new ReadViews(pages(), options);
    views.setLabels(0, labels);
    views.setLabels(1, { b1: 'title' });
    const preview = views.preview(rule('.price')), check = preview.pages[0].readingCheck;
    assert.equal(preview.pages[0].cleanupCheck, undefined);
    assert.equal(views.lastReadingCheck[0], check);
    assert.deepEqual(check.missing.map(b => [b.label, b.block, b.characters, b.cue]), [['price', 'b2', 6, '$11.95']]);
    assert.deepEqual(check.surplus.map(b => b.block), ['b4']);
    assert.match(check.surplus[0].cue, /\[email\]/);
    for (const entry of [...check.missing, ...check.surplus]) {
        assert.ok(entry.selectors.some(s => s.matchesOnPage === 1 && views.pages[0].querySelector(s.selector) === views.blockState[0].nodes.get(entry.block)));
    }
    assert.deepEqual(check.summary, { contentCharacters: 600, contentKeptShare: 1, titleKept: true, priceKept: false,
        clutterCharactersInOutput: views.pages[0].querySelector('section').textContent.length });
    const unknown = preview.pages[1].readingCheck;
    assert.deepEqual([unknown.missing, unknown.surplus, unknown.summary.priceKept, unknown.summary.contentKeptShare], [[], [], null, null]);
    const fixed = views.preview(rule('.related-products')).pages[0].readingCheck;
    assert.deepEqual(fixed, { missing: [], surplus: [], summary: { ...check.summary, priceKept: true, clutterCharactersInOutput: 0 } });
});

test('partial prose counts at 60%, and losing the larger part or title is reported', () => {
    const views = new ReadViews(pages(), options);
    views.setLabels(0, labels);
    assert.equal(views.readingCheck(0, rule('.last')).summary.contentKeptShare, 1);
    const check = views.readingCheck(0, rule('.first', 'h1'));
    assert.deepEqual(check.missing.map(b => b.label), ['content', 'title']);
    assert.equal(check.summary.contentKeptShare, 0);
    assert.equal(check.summary.titleKept, false);
    assert.deepEqual(views.readingCheck(0, {}), { error: 'render-failed' });
});

test('feedback is capped per list, largest first, and summaries cover all labelled blocks', () => {
    const docs = pages();
    for (const doc of docs) doc.querySelector('main').innerHTML = Array.from({ length: 34 }, (_, i) =>
        `<div class="item-${i} ${i < 17 ? 'drop' : 'keep'}">${String.fromCharCode(65 + i).repeat(30 + i)}</div>`).join('');
    const views = new ReadViews(docs, options);
    views.setLabels(0, Object.fromEntries(views.blockLists[0].map(({ id }, i) => [id, i < 17 ? 'content' : 'clutter'])));
    const { missing, surplus, summary } = views.readingCheck(0, rule('.drop'));
    assert.deepEqual([missing.length, surplus.length, missing[0].characters, surplus[0].characters], [15, 15, 46, 63]);
    assert.equal(summary.contentCharacters, 17 * 38);
    assert.equal(summary.clutterCharactersInOutput, 17 * 55);
});

function scripted(replies) {
    const requests = [], outcomes = [];
    const runner = { provider: 'scripted', async generate() {
        const reply = replies.shift();
        if (reply instanceof Error) throw reply;
        return { content: typeof reply === 'string' ? reply : JSON.stringify(reply),
            usage: { prompt_tokens: 10, completion_tokens: 4, prompt_cache_hit_tokens: 2 }, costEstimate: 0.125 };
    } };
    const ledger = {
        async run(r, messages, metadata) {
            requests.push({ messages, metadata });
            return { ...await r.generate(messages), ledgerId: requests.length };
        },
        outcome(id, result) { outcomes.push([id, result]); },
    };
    const run = maxTurns => runLoop({ ...options, pages: pages(), runner, ledger, maxTurns, viewsClass: ReadViews,
        systemPrompt: SYSTEM_PROMPT + READ_GUIDANCE, prepare: prepareReading, site: 'shop.example', provenance: { iteration: 1 } });
    return { run, requests, outcomes };
}

test('two readings precede writing, invalid JSON is not retried, submit checks the revised rule', async () => {
    const { run, requests, outcomes } = scripted([{ labels }, '{', { action: 'preview', rule: rule('.price') },
        { action: 'submit', rule: rule('.related-products') }]);
    const result = await run(2);
    assert.equal(result.accepted, true);
    assert.equal(result.turns, 2);
    assert.deepEqual(result.accounting, { requests: 4, promptTokens: 40, completionTokens: 16, cachedTokens: 8, costEstimate: 0.5,
        failures: 1, reportedUsageRequests: 4, unknownUsageRequests: 0 });
    assert.deepEqual(result.history.slice(0, 2), [
        { turn: 'reading-p1', action: 'reading', outcome: 'accepted', labelled: 4, blocks: 4, skipped: 0 },
        { turn: 'reading-p2', action: 'reading', outcome: 'invalid', labelled: 0, blocks: 4, skipped: 0 },
    ]);
    assert.deepEqual(requests.map(r => r.metadata.turn), ['reading-p1', 'reading-p2', 1, 2]);
    assert.deepEqual(outcomes, [[1, 'accepted'], [2, 'invalid'], [3, 'accepted'], [4, 'accepted']]);
    for (const [i, { messages, metadata }] of requests.slice(0, 2).entries()) {
        assert.equal(messages.length, 2);
        assert.equal(messages[0].content, READ_PROMPT);
        const data = JSON.parse(messages[1].content);
        assert.deepEqual([data.hostname, data.page, data.blocks[0].cue], ['shop.example', i + 1, 'Sensor ' + (i + 1)]);
        assert.doesNotMatch(messages[1].content, /shop@example.com/);
        assert.deepEqual([metadata.iteration, metadata.policy, metadata.experimentPolicy, metadata.site], [1, 'dev', 'P4', 'shop.example']);
    }
    assert.equal(JSON.parse(requests[2].messages[1].content).remainingTurns, 2);
    const preview = JSON.parse(requests[3].messages.at(-1).content).response.pages;
    assert.equal(preview[0].readingCheck.summary.priceKept, false);
    assert.equal(result.readingCheckAtSubmit[0].summary.priceKept, true);
    assert.deepEqual(result.readingCheckAtSubmit[0].surplus, []);
    assert.equal(result.readingCheckAtSubmit[1].summary.priceKept, null);
    assert.deepEqual(result.labels[0].b2, { label: 'price', cue: '$11.95' });
    assert.deepEqual(result.labels[1], {});
});

test('the last writing turn must submit, and a refused reading stops without spending a turn', async () => {
    const last = await scripted([{ labels }, { labels }, { action: 'query', selector: 'main' }]).run(1);
    assert.deepEqual([last.reason, last.turns, last.accounting.requests], ['final-turn-must-submit', 1, 3]);
    const refused = await scripted([{ labels }, new BudgetError('request-cap')]).run(1);
    assert.deepEqual([refused.reason, refused.turns, refused.accounting.requests], ['budget', 0, 1]);
    assert.equal(refused.history.at(-1).turn, 'reading-p2');
});

test('dry read site saves the checks, cues and induction hashes in an isolated trial and ledger', async t => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-read-'));
    const ids = ['dev-01-p1', 'dev-01-p2'];
    t.mock.method(FedRegistry.prototype, 'records', () => ids.map(id => ({ id, site: 'shop.example', sha256: hash(id) })));
    t.mock.method(FedRegistry.prototype, 'load', id => product(ids.indexOf(id) + 1));
    t.mock.method(require('../../../backend/agent/baselines.cjs'), 'forPages', async () => ids.map(() => ({
        P0: { ok: true, html: '<main class="product"></main>' }, P1: { ok: false, html: '' },
    })));
    await runSite({ siteId: 'dev-01', host: 'shop.example', pages: [] }, 'read',
        { split: 'dev', out, dry: true, maxTurns: 2, systemPrompt: SYSTEM_PROMPT, onEvent() {} });
    const trial = JSON.parse(fs.readFileSync(path.join(out, 'sites/dev-01/read-trial.json')));
    assert.equal(trial.promptHash, hash(SYSTEM_PROMPT + READ_GUIDANCE));
    assert.deepEqual(trial.history.map(h => h.action), ['reading', 'reading', 'preview', 'submit']);
    assert.equal(trial.labels[1].b1.label, 'title');
    assert.equal(trial.readingCheckAtSubmit[1].summary.titleKept, true);
    const entries = fs.readFileSync(path.join(out, 'dry-ledger/ledger.jsonl'), 'utf8').trim().split('\n').map(s => JSON.parse(s));
    const requests = entries.filter(e => e.event === 'request');
    assert.equal(requests.length, 4);
    for (const r of requests) {
        assert.deepEqual(r.pageIds, ids);
        assert.deepEqual(r.pageSourceHashes, ids.map(id => hash(id)));
        assert.equal(r.paid, false);
        assert.equal(r.experimentPolicy, 'P4-read');
    }
});

test('a stray block id or label skips only that entry', () => {
    const { ReadViews } = require('../../../backend/agent-fed/read-views.cjs');
    const { JSDOM } = require('jsdom');
    const page = () => new JSDOM('<!doctype html><body><main class="m"><h1>Title here</h1><p>' + 'Body text sentence. '.repeat(8) + '</p></main><aside class="rel"><h2>Related</h2><p>' + 'Other item link text. '.repeat(4) + '</p></aside></body>', { url: 'https://shop.example/x' }).window.document;
    const views = new ReadViews([page(), page()], { mode: 'P4', cueLength: 60 });
    const ids = views.blockLists[0].map(b => b.id);
    const skipped = views.setLabels(0, { [ids[0]]: 'title', b999: 'content', [ids[1]]: 'maybe' });
    assert.equal(skipped, 2);
    assert.deepEqual(Object.keys(views.labels[0]), [ids[0]]);
    assert.throws(() => views.setLabels(1, { b999: 'content' }), /invalid-labels/);
});

// 2026-12-14, 16d attempt 2: widgets nested in a large prose block get their own reading block,
// and an uncleared submit comes back once.
function spec(n) {
    const para = '<p>Flex items are laid out along the main axis of the flex container in order.</p>';
    return new JSDOM(`<!doctype html><body><main class="spec"><h1>Flex ${n}</h1>
        <section class="body">${para.repeat(10)}<blockquote>${para}<details class="tests"><summary>Tests</summary>flex-001.html (live test) (source) flex-002.html</details></blockquote>${para.repeat(6)}</section>
    </main></body>`, { url: 'https://spec.example/flex/' + n });
}
const specRule = (...exclude) => ({ schemaVersion: 3, name: 'Spec', applicability: { hostname: 'spec.example', anchors: [{ selector: 'main.spec', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.spec', multiple: false, required: true }], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: 2, createdAt: '2026-12-14T00:00:00Z' } });

test('read2 lists a nested widget inside a large block and names guideline clutter kinds', () => {
    const docs = [1, 2].map(n => spec(n).window.document);
    const views = new Read2Views(docs, options), list = views.blockLists[0];
    const nested = list.find(b => b.tag === 'details');
    assert.ok(nested, JSON.stringify(list));
    assert.ok(list.some(b => b.id === nested.inside && b.characters > nested.characters));
    assert.match(READ2_PROMPT, /test or implementation-status listings/);
    assert.equal(views.readPrompt, READ2_PROMPT);
    assert.equal(new ReadViews(docs, options).blockLists[0].some(b => b.tag === 'details'), false);
});

test('read2 returns an uncleared submit once, keeps it when resubmitted, and passes a cleared one', () => {
    const docs = [1, 2].map(n => spec(n).window.document);
    const views = new Read2Views(docs, options);
    for (const i of [0, 1]) {
        const page = {};
        for (const b of views.blockLists[i]) page[b.id] = b.tag === 'h1' ? 'title' : b.tag === 'details' ? 'clutter' : 'content';
        views.setLabels(i, page);
    }
    const first = views.reviewSubmit(specRule());
    assert.deepEqual(first.reasons, ['p1:surplus:1', 'p2:surplus:1']);
    assert.match(first.response.submitRefused, /submit this same rule again/);
    assert.equal(views.reviewSubmit({ ...specRule(), provenance: { model: 'other', inductionPages: 2, createdAt: '2026-12-15T00:00:00Z' } }), null);
    const cleared = new Read2Views(docs, options);
    cleared.labels = views.labels;
    assert.equal(cleared.reviewSubmit(specRule('details.tests')), null);
});

test('synth keeps the best candidate and repairs remaining surplus with a precise exclude', () => {
    const docs = [1, 2].map(n => spec(n).window.document);
    const views = new SynthViews(docs, options);
    for (const i of [0, 1]) {
        const page = {};
        for (const b of views.blockLists[i]) page[b.id] = b.tag === 'h1' ? 'title' : b.tag === 'details' ? 'clutter' : 'content';
        views.setLabels(i, page);
    }
    views.preview(specRule());
    const out = views.synthesize(specRule());
    assert.deepEqual(out.rule.exclude, ['details[class~="tests"]']);
    assert.equal(out.notes.repairs.length, 1);
    assert.ok(out.notes.finalScore > out.notes.submittedScore);
    assert.deepEqual(views.readingCheck(0, out.rule).surplus, []);
    // Nothing to repair: the cleared rule is kept as it is.
    assert.deepEqual(views.synthesize(specRule('details.tests')).notes.repairs, []);
});

test('numbered class or id excludes are fragile; synth prefers a stable repaired rule', () => {
    for (const sel of ['div[class~="pf-24_"]', '.convx__section-10', '#block-7', 'div[id="x2"]']) assert.equal(fragile(sel), true, sel);
    for (const sel of ['h2', 'li:nth-child(2)', 'details[class~="tests"]', '.product-media', 'ul.breadcrumb']) assert.equal(fragile(sel), false, sel);
    const docs = [1, 2].map(n => spec(n).window.document);
    for (const d of docs) d.querySelector('details').classList.add('slot-7');
    const views = new SynthViews(docs, options);
    for (const i of [0, 1]) {
        const page = {};
        for (const b of views.blockLists[i]) page[b.id] = b.tag === 'h1' ? 'title' : b.tag === 'details' ? 'clutter' : 'content';
        views.setLabels(i, page);
    }
    const first = views.reviewSubmit(specRule('details.slot-7'));
    assert.deepEqual(first.reasons, ['fragile-exclude:1']);
    assert.equal(views.reviewSubmit(specRule('details.slot-7')), null);
    const out = views.synthesize(specRule('details.slot-7'));
    assert.deepEqual(out.rule.exclude, ['details[class~="tests"]']);
    assert.match(out.notes.chosen, /-stable$/);
});

// 2026-12-14 attempt 4 (synth2): a shop whose add-ons panel class also wraps the specifications.
function shop(n, withSpecs) {
    const prose = '<p class="about">This keyboard has a gasket mount and a solid aluminium case for typing.</p>'.repeat(5);
    const addons = '<div class="panel"><label class="addon">Silent switch pack Brown / 45 Switches $10.39</label><label class="addon">Coiled cable Light Purple / Straight $11.99</label></div>';
    const specs = withSpecs ? '<div class="panel"><div class="specs">Size 121 x 327mm Front Height 21 mm Back Height 34.8 mm Weight 1528 g Battery 4000 mAh Rechargeable</div></div>' : '';
    return new JSDOM(`<!doctype html><body><main class="item">
        <div class="buy"><h1>Keyboard ${n}</h1><span class="price">$1${n}9.00</span><div class="alert alert-warning" role="alert">Warning! This is a demo website and prices are not real.</div></div>
        <div class="about-text">${prose}</div>${addons}${specs}
        <div class="side"><nav class="toc">Contents Overview Features Specifications Downloads Support Contact</nav></div>
    </main></body>`, { url: 'https://kb.example/products/' + n });
}
const shopRule = (...exclude) => ({ schemaVersion: 3, name: 'Product', applicability: { hostname: 'kb.example', anchors: [{ selector: 'main.item', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.item', multiple: false, required: true }], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: 2, createdAt: '2026-12-14T00:00:00Z' } });
function shopViews() {
    const docs = [shop(1, false).window.document, shop(2, true).window.document];
    const views = new Synth2Views(docs, options);
    for (const i of [0, 1]) {
        const page = {};
        for (const b of views.blockLists[i]) page[b.id] = b.tag === 'h1' ? 'title' : /\$1\d9/.test(b.cue) && b.tag === 'span' ? 'price'
            : /^(Warning|Silent|Coiled|Contents)/.test(b.cue) ? 'clutter' : 'content';
        views.setLabels(i, page);
    }
    return views;
}

test('synth2 reads a notice nested in a small block as its own block and names notices in the prompt', () => {
    const views = shopViews();
    const alert = views.blockLists[0].find(b => /Warning/.test(b.cue) && b.inside);
    assert.ok(alert, JSON.stringify(views.blockLists[0].map(b => [b.id, b.tag, b.cue.slice(0, 30), b.inside])));
    assert.equal(views.readPrompt, READ3_PROMPT);
    assert.match(READ3_PROMPT, /warning banners/);
    // Read2 keeps its earlier blocks: no split of the small block.
    const docs = [shop(1, false).window.document, shop(2, true).window.document];
    assert.ok(!new Read2Views(docs, options).blockLists[0].some(b => /Warning/.test(b.cue) && b.inside));
});

test('synth2 replaces an exclude that removes content on a seed with narrow clutter selectors', () => {
    const views = shopViews();
    const submitted = shopRule('div.panel', 'div.side', 'div.alert');
    const lossy = views.readingCheck(1, submitted);
    assert.ok(lossy.summary.contentKeptShare < 0.97, JSON.stringify(lossy.summary));
    const out = views.synthesize(submitted);
    assert.ok(!out.rule.exclude.includes('div.panel'), JSON.stringify([out.rule.exclude, out.notes, views.blockLists.map(l => l.map(b => [b.id, b.tag, b.cue.slice(0, 25), b.inside]))]));
    assert.ok(out.rule.exclude.some(e => /addon/.test(e)), JSON.stringify(out.rule.exclude));
    const check = views.readingCheck(1, out.rule);
    assert.equal(check.summary.contentKeptShare, 1);
    assert.deepEqual(check.surplus, []);
    assert.ok(out.notes.tightened.some(n => n.replaced === 'div.panel'), JSON.stringify(out.notes.tightened));
    // The notice exclude stays: its parent block is judged on its own text (title and price).
    assert.ok(out.rule.exclude.includes('div.alert'), JSON.stringify(out.rule.exclude));
    assert.equal(views.readingCheck(0, shopRule('div.alert')).summary.contentKeptShare, 1);
    // A layout-column exclude that loses nothing gets the widget's own selector as a backup.
    assert.ok(out.rule.exclude.includes('div.side') && out.rule.exclude.some(e => /toc/.test(e)), JSON.stringify(out.rule.exclude));
});

test('synth2 tighten never steps out of the excluded element and skips utility classes', () => {
    for (const sel of ['a[class~="flex"]', 'a[class~="rounded-lg"]', 'div.col-sm-6', 'div[class~="not-prose"]', '.mt-4.flex']) assert.equal(utility(sel), true, sel);
    for (const sel of ['nav[class~="toc"]', 'label[class~="addon"]', 'div.alert', 'section.related-products', 'h2']) assert.equal(utility(sel), false, sel);
    const views = shopViews();
    for (const d of views.pages) d.querySelector('.buy').classList.add('product-main');
    const out = views.synthesize(shopRule('div.alert', 'div.side'));
    // No backup may name the title/price block that holds the notice.
    assert.ok(!out.rule.exclude.some(e => /buy|product-main/.test(e)), JSON.stringify(out.rule.exclude));
    for (const n of out.notes.tightened.filter(n => n.backup)) assert.ok(/toc/.test(n.backup), JSON.stringify(n));
});

test('synth3 counts an excluded contents list as removed although its link texts repeat the headings', () => {
    const page = n => new JSDOM(`<!doctype html><body><main class="doc"><h1>Guide ${n}</h1>
        <nav class="toc"><span>Contents</span> <a href="#o">Overview</a> <a href="#e">Eligibility</a> <a href="#a">Applying</a> <a href="#p">Appeals</a></nav>
        <div class="body"><h2>Overview</h2><p>${'This guide explains who can apply and how decisions are made. '.repeat(4)}</p>
        <h2>Eligibility</h2><p>${'You can apply if you live in the area and meet the income rules. '.repeat(4)}</p>
        <h2>Applying</h2><p>${'Send the form with your documents to the office by post or online. '.repeat(4)}</p>
        <h2>Appeals</h2><p>${'You can appeal within thirty days of the decision letter. '.repeat(4)}</p></div></main></body>`, { url: 'https://gov.example/guide/' + n }).window.document;
    const docRule = (...exclude) => ({ schemaVersion: 3, name: 'Guide', applicability: { hostname: 'gov.example', anchors: [{ selector: 'main.doc', min: 1, max: 1 }] },
        regions: [{ role: 'body', selector: 'main.doc', multiple: false, required: true }], exclude, reveal: [],
        provenance: { model: 'scripted', inductionPages: 2, createdAt: '2026-12-14T00:00:00Z' } });
    const make = Cls => { const v = new Cls([1, 2].map(page), options);
        for (const i of [0, 1]) { const l = {}; for (const b of v.blockLists[i]) l[b.id] = b.tag === 'h1' ? 'title' : /^Contents/.test(b.cue) ? 'clutter' : 'content'; v.setLabels(i, l); }
        assert.ok(Object.values(v.labels[0]).some(x => x.label === 'clutter'), JSON.stringify(v.blockLists[0])); return v; };
    const text = make(Synth2Views), structure = make(Synth3Views);
    // By text alone the removed list still looks kept; by structure it is gone.
    assert.ok(text.readingCheck(0, docRule('nav.toc')).summary.clutterCharactersInOutput > 0);
    assert.equal(structure.readingCheck(0, docRule('nav.toc')).summary.clutterCharactersInOutput, 0);
    assert.equal(structure.readingCheck(0, docRule('nav.toc')).summary.contentKeptShare, 1);
    // So synthesis now repairs it.
    assert.ok(structure.synthesize(docRule()).rule.exclude.some(e => /toc/.test(e)));
});

// 2026-12-14 attempt 6 (cross): faults both seeds agree on, seen on altered copies of the seeds.
const v3 = require('../../../extension/procedure-v3.js');
test('cross: an exclude naming an ordinal slot is replaced by the clutter widget itself', () => {
    const page = n => new JSDOM(`<!doctype html><body><main class="rfc"><h1>Protocol ${n}</h1>
        <section id="section-1"><p>${'The client sends a request line followed by header fields and a body. '.repeat(5)}</p></section>
        <div id="acks"><section id="appendix-A"><h2>Acknowledgements</h2><p>${'Thanks to the working group members who reviewed earlier drafts. '.repeat(3)}</p></section></div>
        <section id="appendix-B"><div class="index">Index A C D absolute-form Section 3 chunked Section 6 close Section 9</div></section>
    </main></body>`, { url: 'https://rfc.example/rfc' + n }).window.document;
    const rfcRule = (...exclude) => ({ schemaVersion: 3, name: 'RFC', applicability: { hostname: 'rfc.example', anchors: [{ selector: 'main.rfc', min: 1, max: 1 }] },
        regions: [{ role: 'body', selector: 'main.rfc', multiple: false, required: true }], exclude, reveal: [],
        provenance: { model: 'scripted', inductionPages: 2, createdAt: '2026-12-14T00:00:00Z' } });
    const make = Cls => { const v = new Cls([1, 2].map(page), options);
        for (const i of [0, 1]) { const l = {}; for (const b of v.blockLists[i]) l[b.id] = b.tag === 'h1' ? 'title' : /^Index/.test(b.cue) ? 'clutter' : 'content'; v.setLabels(i, l); }
        return v; };
    const old = make(Synth3Views), cross = make(CrossViews);
    // Rotation swaps appendix-A and appendix-B and undoes it.
    const undo = cross.rotate(0);
    assert.match(cross.pages[0].querySelector('#appendix-B').textContent, /Acknowledgements/);
    undo();
    assert.match(cross.pages[0].querySelector('#appendix-B').textContent, /^Index/);
    const submitted = rfcRule('section#appendix-B');
    assert.ok(old.synthesize(submitted).rule.exclude.includes('section#appendix-B'));
    const out = cross.synthesize(submitted);
    assert.ok(!out.rule.exclude.includes('section#appendix-B') && out.rule.exclude.some(e => /index/.test(e)), JSON.stringify([out.rule.exclude, out.notes]));
    assert.equal(cross.readingCheck(0, out.rule).summary.contentKeptShare, 1);
    assert.deepEqual(cross.readingCheck(0, out.rule).surplus, []);
});

test('cross: a single region on an anonymous paragraph is allowed several matches', () => {
    const page = (n, ledes = 1) => new JSDOM(`<!doctype html><body><main id="content"><div class="layout__header"><h1>Element ${n}</h1>${'<p>The element represents a self-contained composition in a document.</p>'.repeat(ledes)}</div>
        <div class="layout__body"><p>${'Use it for forum posts, magazine articles, blog entries and product cards. '.repeat(5)}</p></div></main></body>`, { url: 'https://docs.example/el/' + n }).window.document;
    const docRule = { schemaVersion: 3, name: 'Docs', applicability: { hostname: 'docs.example', anchors: [{ selector: 'main#content', min: 1, max: 1 }] },
        regions: [{ role: 'title', selector: 'main#content h1', multiple: false, required: true }, { role: 'lede', selector: 'div.layout__header p', multiple: false, required: true },
            { role: 'body', selector: 'div.layout__body', multiple: false, required: true }], exclude: [], reveal: [],
        provenance: { model: 'scripted', inductionPages: 2, createdAt: '2026-12-14T00:00:00Z' } };
    const v = new CrossViews([1, 2].map(n => page(n)), options);
    for (const i of [0, 1]) { const l = {}; for (const b of v.blockLists[i]) l[b.id] = b.tag === 'h1' ? 'title' : 'content'; v.setLabels(i, l); }
    assert.deepEqual(v.repeating(0, docRule), [1]);
    assert.ok(v.score(docRule).score < v.score(v.relaxed(docRule)).score);
    const out = v.synthesize(docRule);
    assert.equal(out.rule.regions[1].multiple, true);
    assert.equal(out.rule.regions[0].multiple, false);
    assert.equal(out.notes.relaxed, 1);
    const held = page(3, 3);
    assert.throws(() => v3.render(held, docRule), /G1:region-count:1:3/);
    assert.doesNotThrow(() => v3.render(held, out.rule));
});

test('cross2: repair takes a repeated widget selector when every match on both seeds is reading clutter', () => {
    const page = n => new JSDOM(`<!doctype html><body><main class="spec"><h1>Nesting ${n}</h1>
        <div class="body">${Array.from({ length: 8 }, (_, k) => `${'Nested style rules are written inside other rules and apply to descendants. '.repeat(2)}<details class="tests"><summary>Tests</summary>nest-00${k}.html (live test) (source)</details>`).join('')}</div>
        <aside class="note"><details class="example"><summary>Example</summary>This example shows a nested rule with an ampersand selector.</details></aside>
    </main></body>`, { url: 'https://spec.example/nest/' + n }).window.document;
    const make = Cls => { const v = new Cls([1, 2].map(page), options);
        for (const i of [0, 1]) { const l = {}; for (const b of v.blockLists[i]) l[b.id] = b.tag === 'h1' ? 'title' : /^Tests/.test(b.cue) ? 'clutter' : 'content'; v.setLabels(i, l); }
        return v; };
    const old = make(CrossViews), wide = make(Cross2Views);
    assert.ok(!old.synthesize(specRule()).rule.exclude.some(e => /tests/.test(e)));
    // Bare details also matches the example in the note (content).
    assert.equal(wide.clutterOnly('details'), false);
    assert.equal(wide.clutterOnly('details[class~="tests"]'), true);
    assert.ok(wide.blockLists[0].filter(b => /^Tests/.test(b.cue)).every(b => b.inside), JSON.stringify(wide.blockLists[0]));
    const out = wide.synthesize(specRule());
    assert.deepEqual(out.rule.exclude, ['details[class~="tests"]'], JSON.stringify(out.notes));
    // The same widgets as top-level blocks (a back-matter section of their own) stay with the writer.
    const flat = n => new JSDOM(`<!doctype html><body><main class="spec"><h1>Index ${n}</h1><p>${'Nested style rules apply to descendants of the parent rule. '.repeat(20)}</p>
        <section class="index">${Array.from({ length: 8 }, (_, k) => `<dl class="tests">term-${k} Section ${k}.1; Section ${k}.2</dl>`).join('')}</section></main></body>`, { url: 'https://spec.example/i/' + n }).window.document;
    const f = new Cross2Views([1, 2].map(flat), options);
    for (const i of [0, 1]) { const l = {}; for (const b of f.blockLists[i]) l[b.id] = b.tag === 'h1' ? 'title' : /^term/.test(b.cue) ? 'clutter' : 'content'; f.setLabels(i, l); }
    assert.ok(!f.synthesize(specRule()).rule.exclude.some(e => /dl/.test(e)));
    for (const i of [0, 1]) { const c = wide.readingCheck(i, out.rule); assert.equal(c.summary.contentKeptShare, 1); assert.deepEqual(c.surplus, []); }
});
