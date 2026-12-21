'use strict';
// 2026-12-16 (16d debugging, owner): offline counterexamples from the selfcheck5 diagnosis.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { createHash } = require('node:crypto');
const { JSDOM } = require('jsdom');
const { SelfCheck6Views, READ6_PROMPT, SELFCHECK6_GUIDANCE, positions } = require('../../../backend/agent-fed/self-check6.cjs');
const { SelfCheckViews, selfCheck, SELFCHECK5_GUIDANCE } = require('../../../backend/agent-fed/self-check.cjs');
const { READ3_PROMPT } = require('../../../backend/agent-fed/read-views.cjs');
const { parseAction, runLoop, SYSTEM_PROMPT } = require('../../../backend/agent-fed/fed-loop.cjs');
const { FedRegistry, FedLedger, runSite } = require('../../../backend/agent-fed/fed-run.cjs');
// Q18 B (owner 2026-12-20): our loop code records on each parsed rule that the agent wrote it against the
// full page view (selectorView 'full'); everything else in the submitted rule is kept exactly.
const written = r => ({ ...r, selectorView: 'full' });
const sha = s => createHash('sha256').update(s).digest('hex');
const ids = ['dev-01-r1', 'dev-01-r2', 'dev-01-c2'];
const options = { mode: 'P4', check: 'output', pageIds: ids };
const prose = 'A reader needs this detailed product description and the experience of other customers. '.repeat(3).trim();
const vote = 'Was this review helpful? Yes Report Share';
const status = 'Displaying 1-25 | Next';
const product = n => `<main class="product"><h1>Product ${n}</h1><div class="description"><p>${prose.repeat(4)}</p></div><div class="reviews">` +
    Array.from({ length: 10 }, (_, k) => `<article class="review"><p>${prose} ${n}-${k}</p><div class="vote-widget">${vote}</div></article>`).join('') + '</div></main>';
const rule = (exclude = []) => ({ schemaVersion: 3, name: 'Product', applicability: { hostname: 'shop.example', anchors: [{ selector: 'main.product', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.product', multiple: false, required: true }], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: 3, createdAt: '2026-12-16T00:00:00Z' } });
function docs(t, source = product, count = 3) {
    const doms = Array.from({ length: count }, (_, i) => new JSDOM('<!doctype html><body>' + source(i + 1), { url: 'https://shop.example/' + i }));
    t.after(() => doms.forEach(d => d.window.close()));
    return doms.map(d => d.window.document);
}
function labels(views, widget = 'clutter') {
    views.blockLists.forEach((blocks, i) => views.setLabels(i, Object.fromEntries(blocks.map(b => [b.id,
        b.sel === 'div.vote-widget' || b.sel === 'li.statusline' ? widget : b.tag === 'h1' ? 'title' : 'content']))));
    return views;
}
function temp(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'selfcheck6-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir;
}
const ledger = { async run(r, messages) { return r.generate(messages); }, outcome() {} };

test('status lines become consistently named nested groups; listing entries remain content blocks', t => {
    const pages = docs(t, n => `<main class="product"><h1>Books ${n}</h1><ul class="results">` +
        Array.from({ length: 25 }, (_, k) => `<li class="booklink">Book ${k}: ${prose.slice(0, 80)}</li>`).join('') + `<li class="statusline">${status}</li></ul></main>`);
    const views = labels(new SelfCheck6Views(pages, options));
    for (const [i, blocks] of views.blockLists.entries()) {
        const group = blocks.filter(b => b.sel === 'li.statusline');
        assert.equal(group.length, 1); assert.equal(group[0].count, 1); assert.equal(group[0].characters, status.length);
        assert.ok(group[0].inside.length); assert.ok(!blocks.some(b => b.sel === 'li.booklink' && b.count));
        assert.equal(views.nodesFor(i, group[0].id)[0], pages[i].querySelector('li.statusline'));
    }
    assert.deepEqual(views.pageNames, ['p1', 'p2', 'c2']);
});

test('a widget already cut out on one capture is grouped like its nested instances on other captures', t => {
    const pages = docs(t, n => n === 1 ? product(n).replaceAll(prose + ' ', prose.repeat(3) + ' ') : product(n));
    const views = labels(new SelfCheck6Views(pages, options));
    assert.ok(views.blocks(0).some(n => n.classList.contains('vote-widget')));
    for (const blocks of views.blockLists) {
        const widgets = blocks.filter(b => b.sel === 'div.vote-widget');
        assert.equal(widgets.length, 1); assert.equal(widgets[0].count, 10);
    }
    assert.equal(selfCheck(views, rule()).findings.filter(f => f.kind === 'clutter-kept').length, 1);
});

test('the shared 90-block budget drops the group with fewer characters first', t => {
    // At most 40 instances per page are grouped (offline block check, 2026-12-16); plain articles fill the budget.
    // Q18 B (2026-12-20): the footer is now a reading block (full view), so the last plain article has no
    // second block; the base stays at 89 blocks and the two widget groups still overflow the budget by one.
    const pages = docs(t, () => '<main class="product">' + Array.from({ length: 64 }, (_, k) => k < 40
        ? `<article><p>${prose}</p><div class="small-widget">Small vote</div><div class="large-widget">A larger feedback widget today</div></article>`
        : k === 63 ? `<article><p>${prose}</p></article>`
        : `<article><p>${prose}</p><div class="plain">${prose} ${k}</div></article>`).join('') +
        `<footer class="f"><p>${prose} end</p></footer><aside class="g"><p>${prose} side</p></aside></main>`);
    const views = new SelfCheck6Views(pages, options);
    for (const blocks of views.blockLists) {
        assert.equal(blocks.length, 90);
        assert.ok(blocks.some(b => b.sel === 'div.large-widget' && b.count === 40));
        assert.ok(!blocks.some(b => b.sel === 'div.small-widget'));
    }
});

test('ten nested vote widgets per page share a label, safe exclude and one cross-page finding', t => {
    const views = labels(new SelfCheck6Views(docs(t), options));
    for (const [i, blocks] of views.blockLists.entries()) {
        const group = blocks.find(b => b.sel === 'div.vote-widget');
        assert.equal(group.count, 10); assert.equal(group.characters, 10 * vote.length);
        assert.equal(views.blockState[i].groups.get(group.id).length, 10);
    }
    const check = selfCheck(views, rule());
    const found = check.findings.filter(f => f.kind === 'clutter-kept');
    assert.equal(found.length, 1, JSON.stringify(check));
    assert.equal(found[0].sel, 'div.vote-widget'); assert.equal(found[0].instances, 30);
    assert.equal(found[0].characters, 30 * vote.length); assert.deepEqual(found[0].pages, ['p1', 'p2', 'c2']);
    assert.ok(found[0].safeExcludes.some(s => s.selector === 'div.vote-widget'));
    const before = views.readingCheck(0, rule()), after = views.readingCheck(0, rule(['div.vote-widget']));
    const original = labels(new SelfCheckViews(views.pages, options), 'content').readingCheck(0, rule());
    assert.equal(original.summary.contentCharacters - before.summary.contentCharacters, 10 * vote.length);
    assert.equal(before.summary.clutterCharactersInOutput, 10 * vote.length);
    assert.equal(after.summary.clutterCharactersInOutput, 0); assert.equal(after.summary.contentKeptShare, 1);
    assert.equal(after.summary.contentCharacters, before.summary.contentCharacters);
    assert.ok(!selfCheck(views, rule(['div.vote-widget'])).findings.some(f => f.kind === 'exclude-removes-content'));
});

test('conflicting reading labels replace clutter and exclusion-loss findings for the signature', t => {
    const views = labels(new SelfCheck6Views(docs(t), options));
    const blocks = views.blockLists[2];
    views.setLabels(2, Object.fromEntries(blocks.map(b => [b.id, b.tag === 'h1' ? 'title' : 'content'])));
    for (const r of [rule(), rule(['div.vote-widget'])]) {
        const findings = selfCheck(views, r).findings;
        const conflicts = findings.filter(f => f.kind === 'reading-conflict');
        assert.equal(conflicts.length, 1, JSON.stringify(findings));
        assert.deepEqual(conflicts[0].labels, { p1: 'clutter', p2: 'clutter', c2: 'content' });
        assert.equal(conflicts[0].severity, 'check');
        assert.ok(!findings.some(f => f.kind === 'clutter-kept' && f.sel === 'div.vote-widget'));
        assert.ok(!findings.some(f => f.kind === 'exclude-removes-content'));
    }
});

function positionData(doc) {
    return { viewport: { width: 1280, height: 900 }, page: { width: 1280, height: 1000 },
        columns: ['tag', 'x', 'y', 'width', 'height', 'displayNone', 'visibilityHidden', 'opacityZero', 'ariaHidden'],
        rows: [...doc.documentElement.querySelectorAll('*')].filter(n => !n.parentElement.closest('noscript'))
            .map(n => [n.tagName.toLowerCase(), 400, 120, 600, 80, false, false, false, n.classList.contains('concealed')]) };
}
test('browser positions skip noscript descendants, describe hidden blocks, and reject bad alignment', t => {
    const pages = docs(t, () => `<main class="product"><h1>Heading</h1><noscript><i>Fallback</i></noscript><div class="concealed">${prose.repeat(4)}</div></main>`);
    assert.ok(pages[0].querySelector('noscript i'));
    const source = pages.map(positionData), root = temp(t), file = path.join(root, 'positions.json');
    fs.writeFileSync(file, JSON.stringify(source[0]));
    const views = new SelfCheck6Views(pages, { ...options, positions: [file, source[1], source[2]] });
    assert.ok(views.blockLists[0].every(b => /^main 12% 600x80/.test(b.pos)), JSON.stringify(views.blockLists[0]));
    assert.ok(views.blockLists[0].some(b => b.pos.endsWith(' hidden')));
    source[0].rows.forEach(r => { r[0] = 'invalid-tag'; });
    assert.equal(positions(pages[0], source[0]), null);
    const bad = new SelfCheck6Views(pages, { ...options, positions: source });
    assert.ok(bad.blockLists[0].every(b => !Object.hasOwn(b, 'pos')));
    assert.ok(new SelfCheck6Views(pages, options).blockLists[0].every(b => !Object.hasOwn(b, 'pos')));
});

test('small tag mismatches are skipped only when at least 98% still align', t => {
    const pages = docs(t, () => '<main class="product">' + '<p>Content</p>'.repeat(110) + '</main>');
    const data = positionData(pages[0]);
    data.rows.splice(2, 0, ['span', 0, 0, 0, 0]);
    assert.ok(positions(pages[0], data));
    data.rows.splice(3, 0, ...Array.from({ length: 5 }, () => ['span', 0, 0, 0, 0]));
    assert.equal(positions(pages[0], data), null);
});

test('style rows the loader strips and lower-case SVG tag names still align', t => {
    const pages = docs(t, () => '<main class="product">' + '<p>Content</p><svg><path d="M0 0"></path></svg>'.repeat(60) + '</main>');
    const data = positionData(pages[0]);
    data.rows = data.rows.map(r => [String(r[0]).toUpperCase(), ...r.slice(1)]);
    data.rows.splice(2, 0, ...Array.from({ length: 20 }, () => ['STYLE', 0, 0, 0, 0]));
    assert.ok(positions(pages[0], data));
});

test('inline links and varied headings are not grouped; boilerplate widgets are', t => {
    const pages = docs(t, n => '<main class="product">' + Array.from({ length: 12 }, (_, k) =>
        `<article><h3 class="tile-title">Item ${'abcdefghijkl'[k]} ${n}</h3><p>${prose} <a class="term" href="/t${k}">term ${'abcdefghijkl'[k]}word</a></p><div class="vote-widget">${vote}</div></article>`).join('') + '</main>');
    for (const blocks of new SelfCheck6Views(pages, options).blockLists) {
        assert.ok(blocks.some(b => b.sel === 'div.vote-widget' && b.count === 12));
        assert.ok(!blocks.some(b => b.sel === 'a.term' || b.sel === 'h3.tile-title'));
    }
});

test('last-turn changed submit gets one final preview and a seventh must-submit writer request', async t => {
    const pages = docs(t), requests = [], a = rule(), b = rule(['div.vote-widget']), final = rule(['.description']);
    let turn = 0;
    const runner = { provider: 'scripted', async generate(messages) {
        requests.push(messages); turn++;
        return { content: JSON.stringify(turn === 1 ? { action: 'preview', rule: a } : turn < 6 ? { action: 'query', selector: 'main.product' }
            : { action: 'submit', rule: turn === 6 ? b : final }) };
    } };
    const result = await runLoop({ pages, runner, ledger, pageCount: 3, check: 'output', viewsClass: SelfCheck6Views, selfcheck6: true });
    assert.equal(result.accepted, true); assert.equal(result.turns, 7); assert.equal(result.accounting.requests, 7);
    assert.equal(result.history[5].outcome, 'unpreviewed-submit-returned'); assert.deepEqual(result.rule, written(final));
    const observation = JSON.parse(requests[6].at(-1).content);
    assert.equal(observation.mustSubmit, true); assert.equal(observation.remainingTurns, 1); assert.ok(observation.response.selfCheck);
});

test('canonical already-previewed submit accepts directly; an early unpreviewed submit gets just one followup', async t => {
    for (const preview of [true, false]) {
        let turn = 0;
        const original = rule(), reordered = Object.fromEntries(Object.entries(original).reverse());
        const runner = { provider: 'scripted', async generate() {
            return { content: JSON.stringify({ action: ++turn === 1 && preview ? 'preview' : 'submit', rule: turn === 1 ? original : reordered }) };
        } };
        const result = await runLoop({ pages: docs(t), runner, ledger, pageCount: 3, maxTurns: 6, check: 'output', viewsClass: SelfCheck6Views, selfcheck6: true });
        assert.equal(result.accepted, true); assert.equal(result.turns, 2);
        assert.equal(result.history.filter(h => h.outcome === 'unpreviewed-submit-returned').length, preview ? 0 : 1);
    }
});

test('lenient parsing respects strings and escaped braces; old arms keep strict JSON', async t => {
    const action = { action: 'query', selector: 'div[data-name="a}b\\c"]' }, text = JSON.stringify(action) + '</｜｜DSML｜｜ parameter>';
    let parsed;
    assert.deepEqual(parseAction(text, { lenient: true, onParse: p => { parsed = p; } }), action);
    assert.equal(parsed, 'trimmed'); assert.throws(() => parseAction(text));
    for (const invalid of ['{"action":"query","selector":"x}', 'prefix {"action":"query","selector":"x"}', '{broken} junk'])
        assert.throws(() => parseAction(invalid, { lenient: true }));
    for (const arm of ['selfcheck5', 'selfcheck6']) {
        let turn = 0;
        const runner = { provider: 'scripted', async generate() { return { content: JSON.stringify({ action: ++turn === 1 ? 'preview' : 'submit', rule: rule() }) + ' trailing junk' }; } };
        const result = await runLoop({ pages: docs(t), runner, ledger, pageCount: 3, maxTurns: 2, check: 'output', selfcheck6: arm === 'selfcheck6',
            viewsClass: arm === 'selfcheck6' ? SelfCheck6Views : SelfCheckViews });
        assert.equal(result.accepted, arm === 'selfcheck6');
        if (arm === 'selfcheck6') assert.ok(result.history.every(h => h.parse === 'trimmed'));
    }
});

// 2026-12-16 (16d debugging, BBC dev-08): a cut-off writer reply is asked again once; a second one ends the site.
test('a cut-off writer reply is retried once; a second cut-off reply ends the site', async t => {
    let calls = 0;
    const runner = { provider: 'scripted', async generate() {
        if (++calls >= 2) throw Error('provider-incomplete-action');
        return { content: JSON.stringify({ action: 'submit', rule: rule() }) };
    } };
    const result = await runLoop({ pages: docs(t), runner, ledger, pageCount: 3, maxTurns: 1, check: 'output', selfcheck6: true,
        viewsClass: SelfCheck6Views, retryIncomplete: true });
    assert.equal(calls, 3); assert.equal(result.reason, 'provider-error');
    let n = 0;
    const flaky = { provider: 'scripted', async generate() {
        if (++n === 2) throw Error('provider-incomplete-action');
        return { content: JSON.stringify({ action: 'submit', rule: rule() }) };
    } };
    const ok = await runLoop({ pages: docs(t), runner: flaky, ledger, pageCount: 3, maxTurns: 1, check: 'output', selfcheck6: true,
        viewsClass: SelfCheck6Views, retryIncomplete: true });
    assert.equal(n, 3); assert.equal(ok.accepted, true);
});

// 2026-12-16 (16d debugging, iFixit dev-17): a comparison table read as clutter on most pages and as
// content on one is a reading conflict to decide, not 'exclude removes content'.
test('an exclude whose removed text most readings call clutter gets a reading-conflict fix finding', t => {
    const table = n => `<section id="Compare-${1300 + n}"><h2>Which kit is right for you?</h2><table><tr><td>Magnetic cap, auto sleep, quality guarantee ${'feature row '.repeat(12)}</td></tr></table></section>`;
    const pages = docs(t, n => product(n).replace('</main>', table(n) + '</main>'));
    const views = new SelfCheck6Views(pages, options);
    views.blockLists.forEach((blocks, i) => views.setLabels(i, Object.fromEntries(blocks.map(b => {
        const text = views.blockState[i].nodes.get(b.id)?.textContent || '';
        return [b.id, /Which kit/.test(text) && !/Product/.test(text) ? (i === 2 ? 'content' : 'clutter') : b.tag === 'h1' ? 'title' : 'content'];
    }))));
    const check = selfCheck(views, rule(['section[id^="Compare"]']));
    const f = check.findings.find(x => x.kind === 'reading-conflict' && x.selector === 'section[id^="Compare"]');
    assert.ok(f, JSON.stringify(check.findings.map(x => x.kind)));
    assert.equal(f.severity, 'fix'); assert.equal(Object.values(f.labels).filter(l => l === 'clutter').length, 2);
    assert.ok(!check.findings.some(x => x.kind === 'exclude-removes-content' && x.selector === 'section[id^="Compare"]'));
    // Content on most pages stays a content-loss finding.
    views.blockLists.forEach((blocks, i) => views.setLabels(i, Object.fromEntries(blocks.map(b => [b.id, b.tag === 'h1' ? 'title' : 'content']))));
    assert.ok(selfCheck(views, rule(['section[id^="Compare"]'])).findings.some(x => x.kind === 'exclude-removes-content'));
});

test('findings group before the cap and sort fixes by total characters', t => {
    const views = new SelfCheck6Views(docs(t), options), block = views.blockLists[0].find(b => b.sel === 'div.vote-widget');
    const findings = Array.from({ length: 20 }, (_, k) => ({ kind: 'clutter-kept', severity: 'fix', page: views.pageLabel(k % 3), block: block.id,
        characters: vote.length, instances: 1, cue: 'Vote ' + k, safeExcludes: [{ selector: 'div.vote-widget', matches: [10, 10, 10] }] }));
    const grouped = views.groupFindings(findings, []);
    assert.equal(grouped.length, 1); assert.equal(grouped[0].characters, 20 * vote.length); assert.equal(grouped[0].instances, 20);
    labels(views);
    const check = selfCheck(views, rule(Array.from({ length: 30 }, (_, n) => '.slot-' + n)));
    assert.ok(check.findings.length <= 14); assert.ok(JSON.stringify(check).length <= 6000);
});

test('90-block reading requests stay within 1.3x including stable selectors and positions', t => {
    const pages = docs(t, () => '<main class="product">' + Array.from({ length: 90 }, (_, n) =>
        `<article class="story-${String.fromCharCode(97 + Math.floor(n / 26))}${String.fromCharCode(97 + n % 26)}"><p>${prose} ${String.fromCharCode(97 + Math.floor(n / 26))}${String.fromCharCode(97 + n % 26)}</p></article>`).join('') + '</main>');
    const before = new SelfCheckViews(pages, options), after = new SelfCheck6Views(pages, { ...options, positions: pages.map(positionData) });
    assert.equal(before.blockLists[0].length, 90); assert.equal(after.blockLists[0].length, 90);
    const size = (prompt, blocks) => JSON.stringify([{ role: 'system', content: prompt }, { role: 'user', content: JSON.stringify({
        hostname: 'shop.example', page: 1, pageId: 'p1', blocks }) }]).length;
    const oldSize = size(READ3_PROMPT, before.blockLists[0]), newSize = size(READ6_PROMPT, after.blockLists[0]);
    t.diagnostic(`90-block reading request JSON characters: before=${oldSize}, after=${newSize}, ratio=${(newSize / oldSize).toFixed(3)}`);
    assert.ok(newSize <= oldSize * 1.3);
    assert.equal(SELFCHECK6_GUIDANCE.startsWith(SELFCHECK5_GUIDANCE), true);
});

function registryFixture(t) {
    const root = temp(t), learning = ['dev-01-r1', 'dev-01-r2', 'dev-01-c1', 'dev-01-c2', 'dev-01-c3'];
    const capture = (id, corpus) => {
        const sourceFile = `workspace/revision/${corpus}/dev/dev-01/${id}/rendered-dom.html`, file = path.join(root, sourceFile);
        const html = product(id); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, html);
        return { pageId: id, sourceFile, sha256: sha(html), url: 'https://shop.example/' + id.replace(/r([12])$/, 'p$1') };
    };
    const dev = [1, 2, 3, 4, 5].map(n => capture('dev-01-p' + n, 'corpus'));
    const pages = learning.map(id => capture(id, 'corpus-learn'));
    const manifest = { schemaVersion: 1, split: 'dev', sites: [{ siteId: 'dev-01', host: 'shop.example', learning, extras: learning.slice(2), pages }] };
    const learnManifest = path.join(root, 'workspace/revision/corpus-learn/learn-manifest.json');
    const write = () => fs.writeFileSync(learnManifest, JSON.stringify(manifest)); write();
    fs.writeFileSync(path.join(root, 'workspace/revision/corpus/dev-manifest.json'), JSON.stringify({ split: 'dev', sites: [{ siteId: 'dev-01', host: 'shop.example', pages: dev }] }));
    const registry = new FedRegistry({ split: 'dev', root, learnManifest });
    return { root, learning, pages, manifest, write, learnManifest, registry, dev };
}

test('recaptured seed ids and adjacent positions resolve from learning manifest; ledger allows exactly the supplied ids', async t => {
    const f = registryFixture(t), pages = docs(t, product, 1), data = positionData(pages[0]);
    f.pages[0].positionsFile = path.join(path.dirname(f.pages[0].sourceFile), 'positions.json');
    fs.writeFileSync(path.join(f.root, f.pages[0].positionsFile), JSON.stringify(data)); f.write();
    assert.deepEqual(f.registry.learning('dev-01'), f.learning);
    assert.equal(f.registry.resolve(f.learning[0]).positionsFile, path.join(f.root, f.pages[0].positionsFile));
    assert.match(f.registry.resolve('dev-01-p1').file, /corpus\/dev/);
    assert.throws(() => f.registry.resolve('dev-01-r3'), /page-id-required/);
    const fed = new FedLedger({ split: 'dev', siteId: 'dev-01', label: 'P4-selfcheck6', root: f.root, learning: f.learning,
        learnManifest: f.learnManifest, directory: path.join(temp(t), 'ledger') });
    const runner = { provider: 'scripted', async generate() { return { content: '{}' }; } };
    await fed.run(runner, [], { pageIds: f.learning, pageSourceHashes: f.registry.records(f.learning).map(p => p.sha256) });
    for (const id of ['dev-01-p1', 'dev-01-p3', 'dev-02-r1', 'dev-01-c4']) await assert.rejects(fed.run(runner, [], { pageIds: [id] }), /induction-scope/);
    f.manifest.sites[0].learning[0] = 'dev-01-p3'; f.write();
    assert.throws(() => f.registry.learning('dev-01'), /invalid-learning-pages/);
});

test('learning fallback preserves selfcheck5 ids; invalid position paths cannot escape the capture', t => {
    const f = registryFixture(t); delete f.manifest.sites[0].learning; f.write();
    assert.deepEqual(f.registry.learning('dev-01'), ['dev-01-p1', 'dev-01-p2', ...f.learning.slice(2)]);
    f.pages[0].positionsFile = f.learnManifest; f.write();
    assert.throws(() => f.registry.resolve('dev-01-r1'), /positions-outside-capture/);
});

test('dry selfcheck6 reads recaptures with positions and keeps p3-p5 held out', async t => {
    const f = registryFixture(t), out = temp(t), cache = path.resolve(process.env.REVISION_BASELINE_CACHE || 'workspace/revision/dev-runs/baseline-cache-v3');
    f.pages[0].positionsFile = 'positions.json';
    fs.writeFileSync(path.join(f.root, path.dirname(f.pages[0].sourceFile), 'positions.json'),
        JSON.stringify(positionData(docs(t, () => product('dev-01-r1'), 1)[0]))); f.write();
    const redirected = temp(t);
    for (const method of ['mkdirSync', 'existsSync', 'readFileSync', 'writeFileSync']) {
        const original = fs[method];
        t.mock.method(fs, method, (file, ...args) => original(typeof file === 'string' && (file === cache || file.startsWith(cache + path.sep))
            ? path.join(redirected, path.relative(cache, file)) : file, ...args));
    }
    await runSite({ siteId: 'dev-01', host: 'shop.example', pages: f.dev }, 'selfcheck6', { split: 'dev', root: f.root,
        learnManifest: f.learnManifest, out, dry: true, maxTurns: 2, systemPrompt: SYSTEM_PROMPT, onEvent() {} });
    const trial = JSON.parse(fs.readFileSync(path.join(out, 'sites/dev-01/selfcheck6-trial.json')));
    assert.equal(trial.accepted, true, JSON.stringify(trial)); assert.deepEqual(trial.learningPages, f.learning);
    assert.equal(trial.promptHash, sha(SYSTEM_PROMPT + SELFCHECK6_GUIDANCE)); assert.equal(trial.labels.length, 5);
    assert.equal(trial.selfCheckAtSubmit.error, undefined);
    const requests = fs.readFileSync(path.join(out, 'dry-ledger/ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.event === 'request');
    const reading = requests.find(r => r.turn === 'reading-p1');
    const payload = JSON.parse(fs.readFileSync(path.join(out, 'dry-ledger', reading.payloadFile)));
    assert.ok(JSON.parse(payload.messages[1].content).blocks.some(b => b.pos));
    assert.deepEqual(fs.readFileSync(path.join(out, 'rows.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).map(r => r.id), ['dev-01-p3', 'dev-01-p4', 'dev-01-p5']);
});

// 2026-12-16 (16d debugging, check + old tuning sites): last-change regressions and a false 'unstable' alarm.
test('a later rule that drops a clutter-only exclude gets a dropped-exclude fix finding', t => {
    const views = labels(new SelfCheck6Views(docs(t), options));
    const first = views.preview(rule(['div.vote-widget']));
    assert.ok(!first.selfCheck.findings.some(f => f.kind === 'dropped-exclude'));
    const second = views.preview(rule([]));
    const f = second.selfCheck.findings.find(x => x.kind === 'dropped-exclude');
    assert.ok(f); assert.equal(f.selector, 'div.vote-widget'); assert.equal(f.severity, 'fix'); assert.ok(f.characters > 0);
    assert.equal(second.selfCheck.counts['dropped-exclude'], 1);
    const third = views.preview(rule(['div.vote-widget']));
    assert.ok(!third.selfCheck.findings.some(x => x.kind === 'dropped-exclude'));
    // Dropping an exclude that also removed content is not reported.
    views.preview(rule(['div.reviews']));
    assert.ok(!views.preview(rule([])).selfCheck.findings.some(x => x.kind === 'dropped-exclude'));
});

test('a hashed class that matches on every learning page is not flagged unstable in selfcheck6', t => {
    const pages = docs(t, n => product(n).replace('<div class="reviews">', '<aside class="dcr-d7v0u9">Prefer us on Google</aside><div class="reviews">'));
    const views = labels(new SelfCheck6Views(pages, options));
    const check = selfCheck(views, rule(['aside.dcr-d7v0u9']));
    assert.ok(!check.findings.some(f => f.kind === 'unstable-selector'));
    const old = new SelfCheckViews(pages.slice(0, 2), { mode: 'P4', check: 'output' });
    old.blockLists.forEach((blocks, i) => old.setLabels(i, Object.fromEntries(blocks.map(b => [b.id, 'content']))));
    assert.ok(selfCheck(old, rule(['aside.dcr-d7v0u9'])).findings.some(f => f.kind === 'unstable-selector'));
});

test('an early unpreviewed submit comes back without forcing the next turn to submit', async t => {
    let turn = 0; const requests = [];
    const a = rule(), b = rule(['div.vote-widget']);
    const runner = { provider: 'scripted', async generate(messages) {
        requests.push(messages); turn++;
        return { content: JSON.stringify(turn === 1 ? { action: 'submit', rule: a } : turn === 2 ? { action: 'query', selector: 'main.product' }
            : turn === 3 ? { action: 'submit', rule: b } : { action: 'submit', rule: b }) };
    } };
    const result = await runLoop({ pages: docs(t), runner, ledger, pageCount: 3, check: 'output', viewsClass: SelfCheck6Views, selfcheck6: true });
    assert.equal(result.accepted, true); assert.equal(result.turns, 4);
    assert.equal(result.history.filter(h => h.outcome === 'unpreviewed-submit-returned').length, 2);
    const obs = JSON.parse(requests[1].at(-1).content);
    assert.equal(obs.mustSubmit, false); assert.equal(obs.remainingTurns, 5);
});

test('nested wrappers of one widget become one group (outermost); positions past the page height use pixels', t => {
    const pages = docs(t, n => '<main class="product">' + Array.from({ length: 8 }, (_, k) =>
        `<article><p>${prose} ${n}-${k}</p><div class="vote-row"><div class="vote-inner"><div class="vote-label">${vote}</div></div></div></article>`).join('') + '</main>');
    for (const blocks of new SelfCheck6Views(pages, options).blockLists) {
        assert.ok(blocks.some(b => b.sel === 'div.vote-row' && b.count === 8));
        assert.ok(!blocks.some(b => b.sel === 'div.vote-inner' || b.sel === 'div.vote-label'));
    }
    const data = positionData(pages[0]); data.page.height = 50;
    assert.match(positions(pages[0], data).format(pages[0].querySelector('h1') || pages[0].querySelector('p')), /^\w+ 120px /);
});

test('proportionalPresence (2026-12-19, off by default) gives the same totals when blocks are wholly kept or removed', t => {
    class Prop extends SelfCheck6Views { get proportionalPresence() { return true; } }
    assert.equal(new SelfCheck6Views(docs(t), options).proportionalPresence, false);
    const pages = docs(t), a = labels(new SelfCheck6Views(pages, options)), b = labels(new Prop(pages, options));
    for (const r of [rule(), rule(['div.vote-widget'])]) {
        const x = a.readingCheck(0, r).summary, y = b.readingCheck(0, r).summary;
        assert.equal(y.clutterCharactersInOutput, x.clutterCharactersInOutput);
        assert.equal(y.contentCharacters, x.contentCharacters); assert.ok(Math.abs(y.contentKeptShare - x.contentKeptShare) < 1e-9);
    }
});
