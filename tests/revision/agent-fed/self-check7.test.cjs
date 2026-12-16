'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { hash } = require('../../../backend/agent/ledger.cjs');
const { runLoop, SYSTEM_PROMPT } = require('../../../backend/agent-fed/fed-loop.cjs');
const { DryRead, FedRegistry, runSite } = require('../../../backend/agent-fed/fed-run.cjs');
const { prepareReading } = require('../../../backend/agent-fed/read-views.cjs');
const { selfCheck } = require('../../../backend/agent-fed/self-check.cjs');
const { SelfCheck6Views, READ6_PROMPT, SELFCHECK6_GUIDANCE } = require('../../../backend/agent-fed/self-check6.cjs');
const { SelfCheck7Views, READ7_PROMPT, SELFCHECK7_GUIDANCE, RECONCILE7_PROMPT } = require('../../../backend/agent-fed/self-check7.cjs');

const turn = 'reading-reconcile';
const reply = value => ({ content: JSON.stringify(value) });
const widget = { id: 'b1', tag: 'div', sel: 'div.not-prose', cue: 'Next steps', characters: 40, pos: 'left 90% 120x60' };
const heading = { id: 'b2', tag: 'h1', cue: 'Title', characters: 5 };
const ledger = { async run(runner, messages, metadata) { return runner.generate(messages, metadata); }, outcome() {} };

// Exercise the actual page-label replacement and conflict logic with fixed partitions.
async function read(blockLists, labels, reconcile, Views = SelfCheck7Views) {
    const pages = blockLists.map(() => ({ location: { hostname: 'docs.example' } }));
    const views = Object.assign(Object.create(Views.prototype), { blockLists, labels: pages.map(() => ({})), pageNames: ['p1', 'p2', 'c1'] });
    const history = [], calls = [], accounting = { failures: 0 };
    const request = async (name, messages) => {
        calls.push({ name, prompt: messages[0].content, data: JSON.parse(messages[1].content) });
        if (name === turn) return reconcile(messages);
        return { generated: reply({ labels: labels[calls.length - 1] }) };
    };
    const failure = await prepareReading({ views, pages, request, ledger, accounting, history });
    assert.equal(failure, undefined);
    return { views, history, calls, accounting };
}

test('one reconciliation follows the page readings and replaces all matching blocks, preserving other labels', async () => {
    const blocks = [widget, heading, { ...widget, id: 'b3' }];
    const labels = [{ b1: 'content', b2: 'title', b3: 'content' }, { b1: 'clutter', b2: 'title' }, { b1: 'clutter', b2: 'title' }];
    const { views, history, calls } = await read([blocks, blocks, blocks], labels, async messages => ({
        generated: await new DryRead().generate(messages)
    }));
    assert.deepEqual(calls.map(c => c.name), ['reading-p1', 'reading-p2', 'reading-c1', turn]);
    assert.equal(calls.at(-1).prompt, RECONCILE7_PROMPT);
    const { conflicts } = calls.at(-1).data;
    assert.equal(conflicts.length, 1);
    assert.equal(conflicts[0].sel, widget.sel);
    assert.deepEqual(conflicts[0].pages[0], { page: 'p1', label: 'content', cue: widget.cue, pos: widget.pos, characters: 80 });
    assert.deepEqual(history.at(-1), { turn, outcome: 'accepted', conflicts: 1, decided: 1 });
    for (const page of views.labels) assert.deepEqual([page.b1.label, page.b2.label, page.b3.label], ['clutter', 'title', 'clutter']);
    assert.deepEqual(views.readingConflicts(), []);
});

test('cue conflicts normalize case, digits and spaces, ignore short keys and respect selector boundaries', async () => {
    const blocks = ['Which 12 kit is right?', '  WHICH   kit is right?  '].map((cue, i) => [
        { id: 'b1', tag: 'section', characters: 300, cue }, heading, { ...widget, id: 'b3', sel: i ? 'div.links' : undefined }
    ]);
    const { calls, views } = await read(blocks, [{ b1: 'content', b2: 'title', b3: 'content' }, { b1: 'clutter', b2: 'clutter', b3: 'clutter' }],
        messages => {
            const { conflicts } = JSON.parse(messages[1].content);
            assert.equal(conflicts.length, 1);
            assert.ok(!Object.hasOwn(conflicts[0], 'sel'));
            return { generated: reply({ decisions: [{ id: conflicts[0].id, label: 'content', reason: 'Product specifications' }] }) };
        });
    assert.equal(calls.length, 3);
    assert.deepEqual(views.labels.map(p => p.b1.label), ['content', 'content']);
    assert.equal(views.labels[1].b2.label, 'clutter');
});

test('agreement and differences confined to one page spend no request, and selfcheck6 never reconciles', async () => {
    const agreed = await read([[widget], [widget]], [{ b1: 'content' }, { b1: 'content' }]);
    assert.equal(agreed.calls.length, 2);
    const blocks = [[widget, { ...widget, id: 'b3' }, heading], [heading]];
    const result = await read(blocks, [{ b1: 'clutter', b3: 'content', b2: 'title' }, { b2: 'title' }]);
    assert.equal(result.calls.length, 2);
    assert.deepEqual(result.history.at(-1), { turn, outcome: 'skipped', conflicts: 0, decided: 0 });
    const old = await read([[widget], [widget]], [{ b1: 'content' }, { b1: 'clutter' }], null, SelfCheck6Views);
    assert.equal(old.calls.length, 2);
    assert.equal(old.history.length, 2);
    assert.equal(old.views.readingConflicts().length, 1);
    assert.equal(hash(READ6_PROMPT), 'e69d15d46150620df2560460b3ecff9a49500159662d2633515deb9a9dfafcb7');
    assert.equal(hash(SYSTEM_PROMPT + SELFCHECK6_GUIDANCE), 'eeafd78e2da64aa0976fc3d068ba29a33706ff6803f48beb6b915c9c202693a4');
});

test('only the 30 largest conflicts are offered and only valid, requested decisions apply', async () => {
    const blocks = Array.from({ length: 31 }, (_, i) => ({ ...widget, sel: 'div.item-' + i, characters: i + 1, id: 'b' + i }));
    const labels = ['content', 'clutter'].map(label => Object.fromEntries(blocks.map(b => [b.id, label])));
    const { views, history } = await read([blocks, blocks], labels, messages => {
        const { conflicts } = JSON.parse(messages[1].content);
        assert.deepEqual(conflicts.map(c => c.sel), blocks.slice(1).reverse().map(b => b.sel));
        return { generated: reply({ decisions: [{ id: conflicts[0].id, label: 'price' }, { id: conflicts[1].id, label: 'unknown' },
            { id: 'unlisted', label: 'clutter' }] }) };
    });
    assert.deepEqual(history.at(-1), { turn, outcome: 'accepted', conflicts: 30, decided: 1 });
    assert.deepEqual(views.labels.map(p => p.b30.label), ['price', 'price']);
    assert.equal(views.readingConflicts().length, 30);
});

test('a malformed response or rejected reconciliation request leaves the page readings intact', async () => {
    for (const [outcome, reconcile] of [
        ['invalid', () => ({ generated: { content: '{broken' } })],
        ['request-failed', async () => { throw Error('request failed'); }]
    ]) {
        const { views, history, accounting } = await read([[widget], [widget]], [{ b1: 'content' }, { b1: 'clutter' }], reconcile);
        assert.equal(accounting.failures, 1);
        assert.deepEqual(history.at(-1), { turn, outcome, conflicts: 1, decided: 0 });
        assert.deepEqual(views.labels.map(p => p.b1.label), ['content', 'clutter']);
    }
});

const prose = 'The post body explains how the product works and when to use it. '.repeat(12);
const post = (extra = '') => `<main class="post-frame"><h2 style="width:1px;height:1px">Post by Ada, replying to post #2</h2>${extra}<div class="message"><p>${prose}</p></div></main>`;
const seed = () => ({ P0: { ok: true, html: '<main class="post-frame"></main>' }, P1: { ok: false, html: '' } });
const rule = (exclude = []) => ({ schemaVersion: 3, name: 'Post', applicability: { hostname: 'docs.example', anchors: [{ selector: 'main.post-frame', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.post-frame', multiple: false, required: true }], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: 3, createdAt: '2026-12-16T00:00:00Z' } });
function dom(html) {
    const { JSDOM } = require('jsdom');
    return new JSDOM('<!doctype html><body>' + html, { url: 'https://docs.example/post' });
}
function docs(t, ...html) {
    const doms = html.map(dom);
    t.after(() => doms.forEach(d => d.window.close()));
    return doms.map(d => d.window.document);
}
function label(views, tag, value = 'clutter') {
    views.blockLists.forEach((blocks, i) => views.setLabels(i, Object.fromEntries(blocks.map(b => [b.id, b.tag === tag ? value : 'content']))));
    return views;
}

test('a classless post heading gets a grouped structural hint only when safe to exclude', t => {
    const pages = docs(t, post(), post(), post()), options = { check: 'output', baselines: pages.map(seed) };
    const views = label(new SelfCheck7Views(pages, options), 'h2');
    const sel = 'main.post-frame h2';
    assert.equal(new SelfCheck6Views(pages, options).blockLists[0].find(b => b.tag === 'h2').sel, undefined);
    for (const blocks of views.blockLists) assert.equal(blocks.find(b => b.tag === 'h2').sel, sel);
    const found = selfCheck(views, rule()).findings.filter(f => f.kind === 'clutter-kept');
    assert.equal(found.length, 1);
    assert.equal(found[0].instances, 3);
    assert.deepEqual(found[0].safeExcludes.find(h => h.selector === sel).matches, [1, 1, 1]);
    const mixed = docs(t, post(), post('<h2 class="chapter">Real chapter</h2>'), post());
    const other = new SelfCheck7Views(mixed, options);
    other.blockLists.forEach((blocks, i) => other.setLabels(i, Object.fromEntries(blocks.map(b => [b.id, b.sel === sel ? 'clutter' : 'content']))));
    assert.equal(other.clutterOnly(sel), false);
    assert.ok(!selfCheck(other, rule()).findings.some(f => f.safeExcludes?.some(h => h.selector === sel)));
});

test('structural selectors check every page, enforce depth, count and size, and can narrow to direct children', t => {
    const selector = extra => {
        const pages = docs(t, post(), post(extra));
        return new SelfCheck7Views(pages, { baselines: pages.map(seed) }).blockLists[0].find(b => b.tag === 'h2').sel;
    };
    assert.equal(selector('<h2>' + 'x '.repeat(300) + '</h2>'), 'main.post-frame h2');
    assert.equal(selector('<h2>' + 'x'.repeat(301) + '</h2>'), undefined);
    assert.equal(selector('<h2>Other</h2>'.repeat(40)), undefined);
    assert.equal(selector('<div><h2>' + 'x'.repeat(301) + '</h2></div>'), 'main.post-frame > h2');
    const wrap = n => '<main class="post-frame">' + '<div>'.repeat(n) + '<h2>Post by Ada</h2>' + '</div>'.repeat(n) + '</main>';
    const pages = docs(t, wrap(2), wrap(3)), views = new SelfCheck7Views(pages, { baselines: pages.map(seed) });
    assert.equal(views.readingSelector(pages[0].querySelector('h2')), 'main.post-frame h2');
    assert.equal(views.readingSelector(pages[1].querySelector('h2')), undefined);
});

test('only selfcheck7 suppresses an unstable exclude on a subset of pages, and only for clutter', t => {
    const sel = 'aside.dcr-d7v0u9', html = post('<aside class="dcr-d7v0u9">Prefer us on the social network</aside>');
    const pages = docs(t, html, html, post()), options = { check: 'output', baselines: pages.map(seed) };
    const unstable = views => selfCheck(views, rule([sel])).findings.some(f => f.kind === 'unstable-selector' && f.selector === sel);
    assert.ok(unstable(label(new SelfCheck6Views(pages, options), 'aside')));
    const views = label(new SelfCheck7Views(pages, options), 'aside');
    assert.equal(unstable(views), false);
    views.preview(rule([sel]));
    assert.ok(views.preview(rule()).selfCheck.findings.some(f => f.kind === 'dropped-exclude' && f.selector === sel));
    for (const keep of ['content', 'title', 'price']) assert.ok(unstable(label(views, 'aside', keep)));
});

test('cut-off reconciliation retries once, retains original labels on failure and still accepts a writer submit', async t => {
    const pages = docs(t, post(), post(), post()), requests = [];
    const runner = { provider: 'scripted', async generate(messages, { turn: name }) {
        requests.push(name);
        if (messages[0].content === RECONCILE7_PROMPT) throw Error('provider-incomplete-action');
        if (messages[0].content === READ7_PROMPT) {
            const { blocks, page } = JSON.parse(messages[1].content);
            return reply({ labels: Object.fromEntries(blocks.map(b => [b.id, page === 1 && b.tag === 'h2' ? 'clutter' : 'content'])) });
        }
        return reply({ action: 'submit', rule: rule() });
    } };
    const result = await runLoop({ pages, runner, ledger, pageCount: 3, maxTurns: 1, check: 'output', baselines: pages.map(seed),
        viewsClass: SelfCheck7Views, selfcheck6: true, retryIncomplete: true, prepare: prepareReading });
    assert.deepEqual(requests, ['reading-p1', 'reading-p2', 'reading-c1', turn, turn + '-retry', 1, 2]);
    assert.equal(result.accepted, true);
    assert.equal(result.turns, 2);
    assert.equal(result.accounting.requests, 7);
    assert.ok(result.history.some(h => h.turn === turn && h.outcome === 'provider-error' && h.conflicts === 1 && h.decided === 0));
    assert.deepEqual(result.labels.map(p => p.b1.label), ['clutter', 'content', 'content']);
});

test('dry selfcheck7 uses the five learning pages for reconciliation and leaves the writer sequence intact', async t => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-selfcheck7-'));
    t.after(() => fs.rmSync(out, { recursive: true, force: true }));
    const ids = ['r1', 'r2', 'c1', 'c2', 'c3'].map(s => 'dev-01-' + s);
    t.mock.method(FedRegistry.prototype, 'learning', () => ids);
    t.mock.method(FedRegistry.prototype, 'records', () => ids.map(id => ({ id, site: 'docs.example', sha256: hash(id) })));
    t.mock.method(FedRegistry.prototype, 'load', id => dom(post(`<div class="tools">${id === ids[0] ? 'Next steps' : 'Share this article'}</div>`)));
    t.mock.method(require('../../../backend/agent/baselines.cjs'), 'forPages', async () => ids.map(seed));
    await runSite({ siteId: 'dev-01', host: 'docs.example', pages: [] }, 'selfcheck7',
        { split: 'dev', out, dry: true, maxTurns: 2, systemPrompt: SYSTEM_PROMPT, onEvent() {} });
    const trial = JSON.parse(fs.readFileSync(path.join(out, 'sites/dev-01/selfcheck7-trial.json')));
    assert.equal(trial.accepted, true, JSON.stringify(trial));
    assert.deepEqual(trial.learningPages, ids);
    assert.equal(trial.promptHash, hash(SYSTEM_PROMPT + SELFCHECK7_GUIDANCE));
    assert.ok(SELFCHECK7_GUIDANCE.startsWith(SELFCHECK6_GUIDANCE));
    assert.ok(trial.history.some(h => h.turn === turn && h.outcome === 'accepted' && h.decided === 1));
    assert.ok(trial.labels.every(page => Object.values(page).some(b => b.label === 'clutter' && /Next steps|Share this article/.test(b.cue))));
    const requests = fs.readFileSync(path.join(out, 'dry-ledger/ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.event === 'request');
    assert.deepEqual(requests.slice(0, 8).map(r => r.turn), ['reading-p1', 'reading-p2', 'reading-c1', 'reading-c2', 'reading-c3', turn, 1, 2]);
    assert.equal(requests[5].promptHash, hash(RECONCILE7_PROMPT));
    for (const request of requests) {
        assert.deepEqual(request.pageIds, ids);
        assert.equal(request.experimentPolicy, 'P4-selfcheck7');
        assert.equal(request.paid, false);
    }
});
