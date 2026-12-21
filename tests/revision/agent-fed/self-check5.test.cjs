'use strict';
// 2026-12-16 (16d option A, 5 learning pages): synthetic offline captures only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createHash } = require('node:crypto');
const { JSDOM } = require('jsdom');
const { FedRegistry, FedLedger, DryRead, runSite } = require('../../../backend/agent-fed/fed-run.cjs');
const { runLoop, SYSTEM_PROMPT } = require('../../../backend/agent-fed/fed-loop.cjs');
const { Views } = require('../../../backend/agent/outline.cjs');
const { prepareReading, CrossViews, Cross2Views, Cross3Views } = require('../../../backend/agent-fed/read-views.cjs');
const { SelfCheckViews, selfCheck, SELFCHECK_GUIDANCE, SELFCHECK5_GUIDANCE } = require('../../../backend/agent-fed/self-check.cjs');
const baseline = require('../../../backend/agent/baselines.cjs');
const v3 = require('../../../extension/procedure-v3.js');
// Q18 B (owner 2026-12-20): our loop code records on each parsed rule that the agent wrote it against the
// full page view (selectorView 'full'); everything else in the submitted rule is kept exactly.
const written = r => ({ ...r, selectorView: 'full' });
const sha = value => createHash('sha256').update(value).digest('hex');
const ids = ['dev-01-p1', 'dev-01-p2', 'dev-01-c2', 'dev-01-c4', 'dev-01-c5'];
const names = ['p1', 'p2', 'c2', 'c4', 'c5'];
const options = { mode: 'P4', check: 'output', pageIds: ids };
const loopOptions = { mode: 'P4', check: 'output' };
class NamedSelfCheckViews extends SelfCheckViews {
    constructor(pages, options) { super(pages, { ...options, pageIds: ids }); }
}
const note = 'This sensor measures distances with a narrow infrared laser.';
const promo = 'Save on accessories when you order another monitor today.';
const html = (n, widget = `<section class="offer">${promo}</section>`) => `<!doctype html><body><main class="product">
    <h1 class="headline">Sensor ${n}</h1><span class="price">$15</span>
    <div class="description">${('<p>' + note + '</p>').repeat(10)}</div>${widget}</main></body>`;
const rule = (count = 5, exclude = []) => ({ schemaVersion: 3, name: 'Sensor',
    applicability: { hostname: 'shop.example', anchors: [{ selector: 'main.product', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.product', multiple: false, required: true }], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: count, createdAt: '2026-12-16T00:00:00Z' } });
function temp(t, prefix) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
}
function documents(t, count = 5, widget) {
    const doms = Array.from({ length: count }, (_, i) => new JSDOM(html(i + 1, widget?.(i)), { url: 'https://shop.example/' + names[i] }));
    t.after(() => doms.forEach(d => d.window.close()));
    return doms.map(d => d.window.document);
}
function label(views) {
    views.pages.forEach((_, i) => views.setLabels(i, Object.fromEntries(views.blockLists[i].map(b =>
        [b.id, b.tag === 'h1' ? 'title' : b.cue === '$15' ? 'price' : b.cue.startsWith('Save') ? 'clutter' : 'content']))));
    return views;
}
function fixture(t) {
    const root = temp(t, 'selfcheck5-registry-');
    function capture(id, corpus = 'corpus-learn', widget) {
        const sourceFile = `workspace/revision/${corpus}/dev/${id.slice(0, 6)}/${id}/rendered-dom.html`;
        const text = html(id, widget), file = path.join(root, sourceFile);
        fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text);
        return { pageId: id, url: 'https://shop.example/' + id, finalUrl: 'https://www.shop.example/' + id, sha256: sha(text), sourceFile };
    }
    const seed = capture(ids[0], 'corpus');
    const second = capture(ids[1], 'corpus');
    const heldout = [3, 4, 5].map(n => capture('dev-01-p' + n, 'corpus'));
    const extras = ids.slice(2).map(id => capture(id));
    const other = capture('dev-02-c1');
    const learnManifest = path.join(root, 'workspace/revision/corpus-learn/learn-manifest.json');
    const manifest = { schemaVersion: 1, split: 'dev', sites: [
        { siteId: 'dev-01', host: 'shop.example', extras: ids.slice(2), pages: extras },
        { siteId: 'dev-02', host: 'shop.example', extras: ['dev-02-c1'], pages: [other] } ] };
    const write = () => fs.writeFileSync(learnManifest, JSON.stringify(manifest));
    write();
    fs.writeFileSync(path.join(root, 'workspace/revision/corpus/dev-manifest.json'), JSON.stringify({ split: 'dev', sites: [
        { siteId: 'dev-01', host: 'shop.example', pages: [seed, second, ...heldout] } ] }));
    const registry = new FedRegistry({ split: 'dev', root, learnManifest });
    return { root, registry, manifest, extras, write, learnManifest, devPages: [seed, second, ...heldout] };
}
// Frozen baselines.forPages ignores cacheDirectory in its options. Redirect only its
// cache filesystem calls so this integration check never writes the project's workspace/.
function redirectBaselineCache(t, dir) {
    const cache = process.env.REVISION_BASELINE_CACHE ? path.resolve(process.env.REVISION_BASELINE_CACHE)
        : path.resolve(__dirname, '../../../workspace/revision/dev-runs/baseline-cache-v3');
    for (const method of ['mkdirSync', 'existsSync', 'readFileSync', 'writeFileSync']) {
        const original = fs[method];
        t.mock.method(fs, method, (file, ...args) => original(typeof file === 'string' && (file === cache || file.startsWith(cache + path.sep))
            ? path.join(dir, path.relative(cache, file)) : file, ...args));
    }
}

test('learning registry resolves and loads extra ids; frozen seeds still use the dev manifest', t => {
    const f = fixture(t), record = f.registry.resolve(ids[2]);
    assert.deepEqual(Object.keys(record), ['id', 'site', 'siteId', 'url', 'file', 'sha256', 'html', 'manifestHash']);
    assert.ok(Object.isFrozen(record));
    assert.equal(record.siteId, 'dev-01'); assert.equal(record.site, 'shop.example');
    assert.equal(record.sha256, f.extras[0].sha256);
    assert.equal(record.manifestHash, sha(fs.readFileSync(f.learnManifest)));
    assert.deepEqual(f.registry.extras('dev-01'), ids.slice(2));
    assert.deepEqual(f.registry.extras('dev-99'), []);
    assert.equal(f.registry.records(ids).length, 5);
    assert.match(f.registry.resolve(ids[0]).file, /corpus\/dev\//);
    const dom = f.registry.load(ids[2]); t.after(() => dom.window.close());
    assert.equal(dom.manifestPage.id, ids[2]);
    assert.equal(dom.window.document.location.hostname, 'www.shop.example');
    assert.throws(() => f.registry.resolve('dev-01-c0'), /page-id-required/);
    assert.throws(() => f.registry.resolve(ids[2], 'runtime'), /unknown-policy/);
    assert.throws(() => new FedRegistry({ root: f.root, split: 'eval' }).resolve(ids[2]), /ENOENT|evaluation-page-id/);
});

test('learning registry refuses changed hashes, escaped files, wrong hosts and ambiguous records', t => {
    const f = fixture(t), p = f.extras[0], original = { ...p };
    p.sha256 = '0'.repeat(64); f.write();
    assert.throws(() => f.registry.resolve(p.pageId), /source-hash-mismatch/);
    Object.assign(p, original, { sourceFile: 'workspace/revision/corpus/dev/dev-01/dev-01-p1/rendered-dom.html' }); f.write();
    assert.throws(() => f.registry.resolve(p.pageId), /source-outside-corpus/);
    const link = path.join(f.root, 'workspace/revision/corpus-learn/dev/escape.html');
    fs.symlinkSync(path.join(f.root, p.sourceFile), link);
    p.sourceFile = link; f.write();
    assert.throws(() => f.registry.resolve(p.pageId), /source-outside-corpus/);
    Object.assign(p, original, { finalUrl: 'https://evil.shop.example/item' }); f.write();
    assert.throws(() => f.registry.resolve(p.pageId), /page-left-host/);
    Object.assign(p, original); f.manifest.sites[0].pages.push({ ...p }); f.write();
    assert.throws(() => f.registry.resolve(p.pageId), /page-not-in-development-manifest/);
});

test('frozen baselines.forPages accepts the learning registry and real extra ids', async t => {
    const f = fixture(t); redirectBaselineCache(t, temp(t, 'selfcheck5-baselines-'));
    const result = await baseline.forPages([ids[2]], { registry: f.registry });
    for (const policy of ['P0', 'P1']) {
        assert.equal(result[0][policy].ok, true, JSON.stringify(result));
        assert.equal(result[0][policy].sourceHash, f.extras[0].sha256);
    }
});

test('ledger allows explicitly supplied extras only for its own site', async t => {
    const f = fixture(t), directory = temp(t, 'selfcheck5-ledger-');
    const runner = { provider: 'scripted', async generate() { return { content: '{}' }; } };
    const create = extras => new FedLedger({ split: 'dev', siteId: 'dev-01', label: 'P4-selfcheck5', root: f.root,
        directory, learnManifest: f.learnManifest, extras });
    const metadata = { pageIds: ids, pageSourceHashes: f.registry.records(ids).map(p => p.sha256) };
    await create(ids.slice(2)).run(runner, [], metadata);
    await assert.rejects(create([]).run(runner, [], metadata), /induction-scope/);
    await assert.rejects(create([...ids.slice(2), 'dev-02-c1']).run(runner, [], { pageIds: ['dev-02-c1'] }), /induction-scope/);
    await assert.rejects(create(ids.slice(2)).run(runner, [], { pageIds: ['dev-01-p3'] }), /induction-scope/);
});

test('five readings precede writing; all pages are checked, submit is refused once, no synthesis', async t => {
    const pages = documents(t), requests = [], submitted = rule();
    let writer = 0;
    const runner = { provider: 'scripted', model: 'scripted', async generate(messages) {
        if (messages[0].content !== SYSTEM_PROMPT + SELFCHECK5_GUIDANCE) {
            const { blocks } = JSON.parse(messages[1].content);
            return { content: JSON.stringify({ labels: Object.fromEntries(blocks.map(b => [b.id,
                b.tag === 'h1' ? 'title' : b.cue === '$15' ? 'price' : b.cue.startsWith('Save') ? 'clutter' : 'content'])) }) };
        }
        return { content: JSON.stringify({ action: ++writer === 1 ? 'preview' : 'submit', rule: submitted }) };
    } };
    const ledger = { async run(r, messages, metadata) { requests.push({ messages, metadata }); return r.generate(messages); }, outcome() {} };
    const result = await runLoop({ ...loopOptions, pages, runner, ledger, pageCount: 5, maxTurns: 4, viewsClass: NamedSelfCheckViews,
        prepare: prepareReading, systemPrompt: SYSTEM_PROMPT + SELFCHECK5_GUIDANCE });
    assert.equal(result.accepted, true); assert.equal(result.turns, 3); assert.equal(result.accounting.requests, 8);
    assert.deepEqual(requests.slice(0, 5).map(r => r.metadata.turn), names.map(n => 'reading-' + n));
    assert.deepEqual(result.history.map(h => h.action), [...names.map(() => 'reading'), 'preview', 'submit', 'submit']);
    const preview = JSON.parse(requests[6].messages.at(-1).content).response;
    assert.deepEqual(preview.pages.map(p => p.pageId), names);
    assert.deepEqual(new Set(preview.selfCheck.findings.filter(f => f.kind === 'clutter-kept').map(f => f.page)), new Set(names));
    assert.equal(result.history[6].outcome, 'reading-refused');
    assert.ok(result.history[6].reasons.includes('c2:surplus:1'));
    assert.match(JSON.parse(requests[7].messages.at(-1).content).response.submitRefused, /Self-check/);
    assert.deepEqual(result.rule, written(submitted)); assert.equal(result.synthesis, undefined);
    assert.equal(result.selfCheckAtSubmit.error, undefined);
});

test('P4 pageCount accepts 2..5 only; P3 ignores pageCount and defaults retain two-page exchange', async t => {
    const runner = { provider: 'scripted', async generate() { return { content: JSON.stringify({ action: 'submit', rule: rule(2, ['.offer']) }) }; } };
    const ledger = { async run(r) { return r.generate(); }, outcome() {} };
    for (const pageCount of [1, 6, 2.5, '5']) await assert.rejects(runLoop({ pages: documents(t), runner, ledger, pageCount }), /mode-page-count/);
    await assert.rejects(runLoop({ pages: documents(t), runner, ledger }), /mode-page-count/);
    for (const n of [2, 3, 4, 5]) assert.ok((await runLoop({ ...loopOptions, pages: documents(t, n), runner, ledger, pageCount: n, maxTurns: 1 })).accepted);
    assert.ok((await runLoop({ pages: documents(t, 1), runner, ledger, mode: 'P3', pageCount: 99, check: 'output', maxTurns: 1 })).accepted);
    assert.match(SELFCHECK_GUIDANCE, /both pages/); assert.match(SELFCHECK5_GUIDANCE, /all N learning pages/);
});

test('safe excludes and equivalent stable alternatives must preserve content on every extra page', t => {
    const pages = documents(t, 5, i => `<section class="shared slot-1">${i === 2 ? note : promo}</section>`);
    const views = label(new SelfCheckViews(pages, options));
    assert.equal(views.clutterOnly('section.shared'), false);
    const check = selfCheck(views, rule());
    assert.ok(check.findings.some(f => f.kind === 'clutter-kept'));
    assert.ok(check.findings.filter(f => f.kind === 'clutter-kept').every(f => !f.safeExcludes.some(s => s.selector.includes('shared'))));
    const loss = selfCheck(views, rule(5, ['.shared'])).findings.find(f => f.kind === 'exclude-removes-content');
    assert.ok(loss.pages.some(p => p.page === 'c2' && p.content > 0));
    pages[2].querySelector('.shared').classList.remove('shared');
    const unstable = selfCheck(views, rule(5, ['.slot-1'])).findings.find(f => f.kind === 'unstable-selector');
    assert.ok(!unstable.alternatives.some(s => s.includes('shared')));
});

test('Cross variants stay bounded to p1/p2 while real extras are scored', t => {
    for (const Class of [CrossViews, Cross2Views, Cross3Views, SelfCheckViews]) {
        const views = label(new Class(documents(t), options)), rotated = [];
        const rotate = views.rotate.bind(views);
        views.rotate = i => { rotated.push(i); return rotate(i); };
        const scored = views.score(rule());
        assert.equal(scored.checks.length, 7); assert.deepEqual(rotated, [0, 1]);
        assert.ok(scored.checks[4].surplus.length);
    }
});

test('five-page preview reuses real renders and total self-check limits still apply', t => {
    const views = label(new SelfCheckViews(documents(t), options));
    let renders = 0;
    const render = v3.render;
    t.mock.method(v3, 'render', (...args) => { renders++; return render(...args); });
    views.preview(rule());
    // gate uses its internal render; no seed rerenders or rotations are needed here.
    assert.equal(renders, 0); assert.equal(views.previewChecks, undefined);
    const invalid = views.preview({ ...rule(), regions: [{ ...rule().regions[0], selector: '.absent' }] });
    assert.equal(renders, 0);
    assert.deepEqual(invalid.selfCheck.findings.filter(f => f.kind === 'render-failed').map(f => f.page), names);
    const check = selfCheck(views, rule(5, Array.from({ length: 30 }, (_, n) => '.slot-' + n)));
    assert.ok(check.findings.length <= 14); assert.ok(JSON.stringify(check).length <= 6000);
});

test('two-page initial, queries and base previews keep the frozen observation bytes', t => {
    const pages = documents(t, 2), views = label(new SelfCheckViews(pages, options));
    const frozen = new Views(pages, options), r = rule(2);
    assert.equal(JSON.stringify(views.initial()), JSON.stringify(frozen.initial()));
    assert.equal(JSON.stringify(views.query('section')), JSON.stringify(frozen.query('section')));
    const actual = views.preview(r), expected = frozen.preview(r);
    delete actual.selfCheck;
    actual.pages.forEach(p => delete p.readingCheck);
    assert.equal(JSON.stringify(actual), JSON.stringify(expected));
});

test('selfcheck5 dry run records five learning ids and leaves held-out selection to the dev manifest', async t => {
    const f = fixture(t), out = temp(t, 'selfcheck5-dry-');
    redirectBaselineCache(t, temp(t, 'selfcheck5-cache-'));
    await runSite({ siteId: 'dev-01', host: 'shop.example', pages: f.devPages }, 'selfcheck5',
        { split: 'dev', out, root: f.root, learnManifest: f.learnManifest, dry: true, maxTurns: 2, systemPrompt: SYSTEM_PROMPT, onEvent() {} });
    const trial = JSON.parse(fs.readFileSync(path.join(out, 'sites/dev-01/selfcheck5-trial.json')));
    assert.equal(trial.accepted, true, JSON.stringify(trial)); assert.deepEqual(trial.learningPages, ids);
    assert.equal(trial.rule.provenance.inductionPages, 5);
    assert.equal(trial.promptHash, sha(SYSTEM_PROMPT + SELFCHECK5_GUIDANCE));
    assert.equal(trial.labels.length, 5); assert.equal(trial.selfCheckAtSubmit.error, undefined);
    const requests = fs.readFileSync(path.join(out, 'dry-ledger/ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.event === 'request');
    assert.equal(requests.length, 7);
    assert.ok(requests.every(r => JSON.stringify(r.pageIds) === JSON.stringify(ids)));
    const rows = fs.readFileSync(path.join(out, 'rows.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(rows.map(r => r.id), ['dev-01-p3', 'dev-01-p4', 'dev-01-p5']);
    assert.deepEqual(rows.map(r => r.sourceSha256), f.devPages.slice(2).map(p => p.sha256));
});

test('selfcheck5 without extras fails before reading or writing requests', async t => {
    const f = fixture(t), out = temp(t, 'selfcheck5-empty-');
    f.manifest.sites[0].extras = []; f.write();
    t.mock.method(DryRead.prototype, 'generate', () => { assert.fail('no model calls without extras'); });
    await runSite({ siteId: 'dev-01', host: 'shop.example', pages: [] }, 'selfcheck5',
        { split: 'dev', out, root: f.root, learnManifest: f.learnManifest, dry: true, onEvent() {} });
    const trial = JSON.parse(fs.readFileSync(path.join(out, 'sites/dev-01/selfcheck5-trial.json')));
    assert.equal(trial.reason, 'runner-error:no-extra-learning-pages');
    assert.ok(!fs.existsSync(path.join(out, 'dry-ledger/ledger.jsonl')));
});

test('observation sizes: initial and preview JSON for two versus five learning pages', t => {
    const sizes = [];
    for (const count of [2, 5]) {
        const views = label(new SelfCheckViews(documents(t, count), options));
        const initial = JSON.stringify(views.initial()).length, preview = JSON.stringify(views.preview(rule(count))).length;
        sizes.push({ pages: count, initial, preview });
    }
    t.diagnostic('observation JSON characters: ' + JSON.stringify(sizes));
    assert.ok(sizes[1].preview <= 2.55 * sizes[0].preview, JSON.stringify(sizes));
});
