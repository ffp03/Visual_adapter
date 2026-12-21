'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { JSDOM } = require('jsdom');
const v3 = require('../../../extension/procedure-v3.js');
const { hash } = require('../../../backend/agent/ledger.cjs');
const { runLoop, SYSTEM_PROMPT } = require('../../../backend/agent-fed/fed-loop.cjs');
const { FedRegistry, runSite } = require('../../../backend/agent-fed/fed-run.cjs');
const { prepareReading } = require('../../../backend/agent-fed/read-views.cjs');
const { SelfCheck10Views } = require('../../../backend/agent-fed/self-check10.cjs');
const { SelfCheck11Views, READ11_PROMPT, SELFCHECK11_GUIDANCE } = require('../../../backend/agent-fed/self-check11.cjs');
// Q18 B (owner 2026-12-20): our loop code records on each parsed rule that the agent wrote it against the
// full page view (selectorView 'full'); everything else in the submitted rule is kept exactly.
const written = r => ({ ...r, selectorView: 'full' });

const prose = 'The article explains when to apply this procedure and how to interpret the result. '.repeat(10);
const seed = () => ({ P0: { ok: true, html: '<main class="story"></main>' }, P1: { ok: false, html: '' } });
const dom = extra => new JSDOM('<!doctype html><body><main class="story"><div><p>' + prose + '</p></div>' + extra + '</main>',
    { url: 'https://docs.example/story' });
const rule = (exclude = []) => ({ schemaVersion: 3, name: 'Article',
    applicability: { hostname: 'docs.example', anchors: [{ selector: 'main.story', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.story', multiple: false, required: true }], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: 3, createdAt: '2026-12-16T00:00:00Z' } });
function docs(t, extra) {
    const doms = [0, 1, 2].map(i => dom(typeof extra === 'function' ? extra(i) : extra));
    t.after(() => doms.forEach(d => d.window.close()));
    return doms.map(d => d.window.document);
}
const label = b => b.tag === 'p' || b.tag === 'section' ? 'content' : 'clutter';
function labelled(pages, decide = label, Views = SelfCheck11Views) {
    const v = new Views(pages, { check: 'output', baselines: pages.map(seed) });
    v.blockLists.forEach((blocks, i) => v.setLabels(i, Object.fromEntries(blocks.map(b => [b.id, decide(b, i)]))));
    return v;
}
const preview = rule => ({ action: 'preview', rule }), submit = rule => ({ action: 'submit', rule });
const detail = 'Additional information that must remain available for every reader.';
const promo = 'Sign up for a newsletter about this product';
async function write(t, actions, maxTurns = actions.length - 1) {
    const pages = docs(t, '<h1>Title</h1><div class="price">Price today</div><section class="detail">' + detail +
        '</section><aside class="promo">' + promo + '</aside><div class="tiny">Tiny</div>');
    const ledger = { async run(r, messages) { return r.generate(messages); }, outcome() {} };
    const runner = { provider: 'scripted', async generate(messages) {
        const { blocks } = JSON.parse(messages[1].content);
        if (blocks) {
            assert.equal(messages[0].content, READ11_PROMPT);
            const labels = Object.fromEntries(blocks.map(b => [b.id, b.tag === 'h1' ? 'title' : b.cue === 'Price today' ? 'price' : label(b)]));
            return { content: JSON.stringify({ labels }) };
        }
        return { content: JSON.stringify(actions.shift()) };
    } };
    const result = await runLoop({ pages, pageCount: pages.length, runner, ledger, check: 'output', baselines: pages.map(seed),
        viewsClass: SelfCheck11Views, selfcheck6: true, selectChecked: true, prepare: prepareReading, maxTurns });
    assert.equal(actions.length, 0);
    return result;
}

test('selection checks even the fresh extra-turn submit and keeps the earlier, gated rule unchanged', async t => {
    const best = rule(['.promo', '.tiny']), lost = rule([...best.exclude, '.detail']);
    const result = await write(t, [preview(best), submit(rule()), submit(lost)]);
    assert.equal(result.accepted, true);
    assert.equal(result.gate.accepted, true);
    assert.deepEqual(result.rule, written(best));
    assert.equal(result.accounting.requests, 6);
    assert.equal(result.history.at(-3).outcome, 'unpreviewed-submit-returned');
    const last = result.history.at(-1);
    assert.equal(last.action, 'final-selection');
    assert.equal(last.chosen, 'earlier');
    assert.equal(last.turn, 1);
    assert.equal(last.errors.submitted, 3 * detail.length);
    assert.deepEqual(last.errors.earlier, [{ turn: 1, error: 0 }, { turn: 2, error: 3 * (promo.length + 4) }]);
    assert.ok(result.readingCheckAtSubmit.every(c => c.summary.contentKeptShare === 1));
    assert.ok(!result.selfCheckAtSubmit.counts['exclude-removes-content']);
    assert.ok(!result.synthesis);
});

test('selection favors equal, better and within-margin submissions and skips rejected previews', async t => {
    const best = rule(['.promo', '.tiny']), close = rule(['.promo']), worse = rule();
    for (const [first, final] of [[best, best], [worse, best], [best, close]]) {
        const result = await write(t, [submit(first), submit(final)]);
        assert.deepEqual(result.rule, written(final));
        assert.equal(result.history.at(-1).chosen, 'submitted');
        assert.equal(result.history.at(-1).turn, 2);
        assert.equal(result.history.at(-1).margin, Math.max(20, 3 * (prose.trim().length + detail.length) * 0.01));
    }
    const invalid = { ...best, name: '' };
    const result = await write(t, [preview(invalid), submit(worse), submit(worse)]);
    assert.deepEqual(result.rule, written(worse));
    assert.deepEqual(result.history.at(-1).errors.earlier.map(e => e.turn), [2]);
    const rejected = await write(t, [submit(best), submit(invalid)]);
    assert.equal(rejected.accepted, false);
    assert.ok(!rejected.history.some(h => h.action === 'final-selection'));
});

test('a missing title or price on each page costs 10000 per field, even with the output-only gate', async t => {
    const result = await write(t, [submit(rule()), submit(rule(['h1', '.price', '.promo', '.tiny']))]);
    assert.equal(result.history.at(-1).errors.submitted, 60000);
    assert.deepEqual(result.rule, written(rule()));
});

// The same partial tab-strip fixture used by self-check10.test.cjs.
const extras = ['<div role="tablist"><span>TypeScript JavaScript</span></div>',
    '<section><p>Install the package with <span role="tablist">npm pnpm yarn bun</span> then run the development server command shown below.</p></section>',
    '<section><p>Install the package and run it.</p></section>'];
const tabs = '[role="tablist"]';
test('one text verdict survives region changes, partial matches, dropped excludes and merge offers', t => {
    const v = labelled(docs(t, i => extras[i]));
    const verdict = v.excludeVerdict(tabs);
    assert.equal(verdict.kind, 'mixed');
    assert.equal(verdict.content, 'npm pnpm yarn bun'.length);
    assert.equal(verdict.clutter, 'TypeScript JavaScript'.length);
    const first = v.preview(rule([tabs])).selfCheck;
    assert.equal(first.findings.find(f => f.selector === tabs).kind, 'reading-conflict');
    const second = v.preview({ ...rule(), regions: [{ role: 'body', selector: 'main > div', required: true, multiple: true }] }).selfCheck;
    assert.equal(v.excludeVerdict(tabs), verdict);
    assert.ok(!second.counts['dropped-exclude']);
    assert.ok(!second.mergedRule?.selectorsAdded.includes(tabs));
    for (const f of second.findings) for (const h of f.safeExcludes || []) assert.equal(v.excludeVerdict(h.selector).kind, 'clutter-only');
});

test('a clutter-only verdict wins over opposite stability and slot advice, even after an exclude is dropped', t => {
    const sel = '.slot-7', pages = docs(t, i => i ? '' :
        '<aside class="slot-7">Share this story with a friend</aside><aside class="slot-8">' + detail + '</aside>');
    const decide = b => b.cue === detail ? 'content' : label(b);
    const v = labelled(pages, decide);
    assert.equal(v.excludeVerdict(sel).kind, 'clutter-only');
    assert.ok(labelled(pages, decide, SelfCheck10Views).preview(rule([sel])).selfCheck.counts['altered-copy']);
    const first = v.preview(rule([sel])).selfCheck;
    assert.ok(!first.counts['unstable-selector'] && !first.counts['altered-copy']);
    const check = v.preview(rule()).selfCheck;
    assert.ok(check.findings.some(f => f.kind === 'dropped-exclude' && f.selector === sel));
    assert.ok(!check.counts['unstable-selector'] && !check.counts['altered-copy']);
    assert.equal(check.counts['dropped-exclude'], 1);
    assert.equal(check.fix, check.findings.filter(f => f.severity === 'fix').length);
});

test('one content vote and two clutter votes give a neutral conflict with cues and no score contribution', t => {
    const v = labelled(docs(t, '<aside class="noticebox">' + detail + '</aside>'), (b, i) => i ? label(b) : 'content');
    const response = v.preview(rule(['.noticebox'])), check = response.selfCheck;
    const conflict = check.findings.find(f => f.kind === 'reading-conflict' && f.selector === '.noticebox');
    assert.equal(conflict.severity, 'check');
    assert.deepEqual(conflict.labels, { p1: 'content', p2: 'clutter', c1: 'clutter' });
    assert.deepEqual(conflict.contentCues, [{ page: 'p1', cue: detail.slice(0, 60) }]);
    assert.ok(!check.counts['exclude-removes-content']);
    assert.ok(response.pages.every(p => p.readingCheck.summary.contentCharacters === prose.trim().length));
    assert.equal(v.excludeVerdict('.noticebox').conflict, 3 * detail.length);
});

test('20 labelled characters on at least two pages are needed for a fix and the exclusion must affect a region', t => {
    for (const [lengths, kind] of [[[20, 20, 0], 'exclude-removes-content'], [[20, 19, 0], 'reading-conflict']]) {
        const pages = docs(t, i => lengths[i] ? '<section class="detail">' + 'x'.repeat(lengths[i]) + '</section>' : '');
        const v = labelled(pages), candidate = rule(['.detail']);
        const finding = v.preview(candidate).selfCheck.findings.find(f => f.kind === kind);
        assert.equal(finding.severity, kind === 'exclude-removes-content' ? 'fix' : 'check');
        candidate.regions[0].selector = 'p';
        assert.ok(!v.preview(candidate).selfCheck.counts['exclude-removes-content']);
    }
});

test('weak selector warnings are advisory and cannot return a submit', t => {
    const pages = docs(t, ''), candidate = rule(['.missing-7']);
    for (const [Views, severity] of [[SelfCheck10Views, 'fix'], [SelfCheck11Views, 'check']]) {
        const v = labelled(pages, label, Views), response = v.preview(candidate);
        for (const kind of ['unstable-selector', 'over-specific-selector'])
            assert.equal(response.selfCheck.findings.find(f => f.kind === kind).severity, severity);
        if (Views === SelfCheck11Views) {
            assert.equal(response.selfCheck.fix, 0);
            assert.equal(v.reviewPreviewedSubmit(candidate, response), null);
        }
    }
});

test('the offer and empty-widget hints only recommend clutter, including when a current exclude cuts prose', t => {
    const pages = docs(t, i => '<section class="detail">' + detail + '</section>' +
        '<aside class="promo">' + promo + '</aside><div class="related">' + (i ? 'Other items' : '') +
        '</div><div class="popular"></div>');
    const v = labelled(pages), initial = rule(['.detail']);
    const check = v.preview(initial).selfCheck;
    assert.equal(check.counts['exclude-removes-content'], 1);
    assert.ok(check.mergedRule.rule.exclude.length);
    assert.ok(check.mergedRule.rule.exclude.every(s => v.clutterOnly(s)));
    assert.deepEqual(initial.exclude, ['.detail']);
    const widgets = check.findings.filter(f => f.kind === 'empty-widget');
    assert.ok(widgets.length);
    assert.ok(widgets.every(f => f.selectors.length && f.selectors.every(h => v.clutterOnly(h.selector))));
    assert.equal(v.excludeVerdict('.popular').kind, 'mixed');
});

test('a link box inside loose prose has its own selector and owner, with no double counting', t => {
    const host = prose.slice(0, 625).trim(), links = 'Follow these links to related reading. '.repeat(6).trim();
    const pages = docs(t, '<div class="article-copy">' + host +
        '<div class="related-links"><a href="/more">' + links + '</a></div></div>');
    const v = labelled(pages, b => b.cue.startsWith('Follow') ? 'clutter' : 'content');
    for (const [i, blocks] of v.blockLists.entries()) {
        const widget = blocks.find(b => b.cue.startsWith('Follow')), parent = blocks.find(b => b.id === widget.inside[0]);
        assert.equal(parent.sel, '.article-copy');
        assert.deepEqual([...pages[i].querySelectorAll(widget.sel)], v.nodesFor(i, widget.id));
        const before = v.readingCheck(i, rule()).summary, after = v.readingCheck(i, rule([widget.sel])).summary;
        assert.equal(before.contentCharacters, host.length + prose.trim().length);
        assert.equal(before.clutterCharactersInOutput, links.length);
        assert.equal(after.contentKeptShare, 1);
        assert.equal(after.clutterCharactersInOutput, 0);
        assert.equal(v.excludeVerdict(widget.sel).kind, 'clutter-only');
    }
});

test('outermost recurring boxes and repeated headings are cut within the block budget', t => {
    const widgets = page => Array.from('abcdefghij', (s, i) => '<section class="unit-' + s + '"><div class="inner-' + s +
        '">' + 'text'.repeat(i + 8) + ['a', 'b', 'c'][page] + '</div></section>').join('');
    const pages = docs(t, i => '<div class="full-story">' + prose.repeat(3) + widgets(i) + '</div>' +
        '<div class="box-story">' + prose.slice(0, 260) + '<div class="moving">Different text for ' + ['red','blue','green'][i] +
        '</div><div class="more"><h3>Same heading</h3>' + 'A'.repeat(201) + '</div></div>');
    const v = labelled(pages);
    for (const blocks of v.blockLists) {
        assert.ok(blocks.length <= 90);
        assert.equal(blocks.filter(b => b.inside && b.tag === 'section').length, 8);
        assert.ok(!blocks.some(b => b.sel?.includes('inner-')));
        assert.ok(blocks.some(b => b.inside && b.sel === '.moving'));
        assert.ok(blocks.some(b => b.inside && b.sel === '.more'));
    }
});

test('the largest eligible sub-blocks fill the remaining page budget up to 90', t => {
    const pages = docs(t, i => Array.from('abcdefghijkl', host =>
        '<div class="story-' + host + '">' + prose.slice(0, 400) +
        Array.from('abcdefgh', (part, k) => '<section class="piece-' + host + part + '">' +
            ['a','b','c'][i].repeat(20 + k) + '</section>').join('') + '</div>').join(''));
    const v = labelled(pages);
    for (const blocks of v.blockLists) {
        assert.equal(blocks.length, 90);
        assert.equal(blocks.filter(b => b.inside && b.characters === 27).length, 12);
        assert.ok(!blocks.some(b => b.inside && b.characters === 20));
    }
});

test('structural and attribute selectors are exact, digit-free and redacted, and ambiguous names are marked', t => {
    const pages = docs(t, '<h1 id="headline">Main story</h1><section>Information about this story and what to read next</section>' +
        '<div data-box-name="extras" data-external-link="https://example.com/path">Extra information</div>' +
        '<div class="not-prose"><a href="/more">Links to related topics</a></div>' +
        '<div class="not-prose"><pre>Code that the reader needs</pre></div>' +
        '<div class="same">First item</div><div class="same">Second item</div>');
    const v = labelled(pages, b => b.cue.startsWith('Code') ? 'content' : label(b));
    for (const [i, blocks] of v.blockLists.entries()) {
        const section = blocks.find(b => b.tag === 'section');
        assert.ok(section.sel.includes(' > '));
        assert.match(blocks.find(b => b.cue === 'Extra information').sel, /data-box-name/);
        for (const b of blocks) {
            assert.ok(b.sel && b.sel.length <= 300 && !/\d|https:/.test(b.sel));
            assert.ok(v3.validSelector(b.sel, pages[i]));
            if (!b.shared) assert.deepEqual([...pages[i].querySelectorAll(b.sel)], v.nodesFor(i, b.id));
        }
        assert.ok(blocks.filter(b => b.cue.endsWith('item')).every(b => b.shared));
    }
    const check = v.preview(rule()).selfCheck;
    assert.equal(v.excludeVerdict('.not-prose').kind, 'mixed');
    assert.ok(!check.mergedRule?.selectorsAdded.includes('.not-prose'));
    const links = check.findings.find(f => f.kind === 'clutter-kept' && f.cue.startsWith('Links'));
    assert.ok(links.safeExcludes.length);
    assert.ok(links.safeExcludes.every(h => v.clutterOnly(h.selector)));
});

test('clutter hints try exact structural names when the local selector cuts prose on another page', t => {
    const pages = docs(t, i => i === 0 ? '<div class="candidate">Newsletter invitation</div>' :
        '<section>Article prose with <div class="candidate">' + (i === 1 ? 'short detail' : 'more words') + '</div> that matters here</section>');
    const v = labelled(pages);
    assert.equal(v.excludeVerdict('.candidate').kind, 'mixed');
    const check = v.preview(rule()).selfCheck;
    const hints = check.findings.find(f => f.kind === 'clutter-kept').safeExcludes;
    assert.ok(hints.some(h => h.selector.includes(' > ') && v.clutterOnly(h.selector)));
    assert.ok(check.mergedRule.selectorsAdded.every(s => v.clutterOnly(s)));
});

test('button children survive rendering, including non-disclosures, and form values remain private', t => {
    const pages = docs(t, '<section>Quantity: <button value="private"><span>Decrease quantity</span></button> ' +
        '<span role="button">Increase quantity</span><textarea>private</textarea></section>');
    const output = v3.render(pages[0], rule());
    assert.equal(output.querySelector('button').textContent, 'Decrease quantity');
    assert.ok(!output.querySelector('button').hasAttribute('value'));
    const old = labelled(pages, label, SelfCheck10Views), v = labelled(pages);
    const expected = 'Quantity: Decrease quantity Increase quantity';
    assert.equal(old.blockLists[0].find(b => b.tag === 'section').characters, 'Quantity: Increase quantity'.length);
    const block = v.blockLists[0].find(b => b.tag === 'section');
    assert.equal(block.cue, expected);
    assert.equal(block.characters, expected.length);
    assert.equal(v.excludeVerdict('button').content, 3 * 'Decrease quantity'.length);
    assert.equal(v.excludeVerdict('[role="button"]').content, 3 * 'Increase quantity'.length);
    assert.equal(v.readingCheck(0, rule()).summary.contentKeptShare, 1);
});

test('repeated small controls use group ownership, and unlabelled text is accounted for separately', t => {
    const pages = docs(t, '<section class="reviews">' + prose.slice(0, 240) +
        '<button aria-label="Previous">Previous image</button><button aria-label="Previous">Previous image</button></section>');
    const v = labelled(pages);
    const group = v.blockLists[0].find(b => b.count === 2);
    assert.equal(group.characters, 2 * 'Previous image'.length);
    assert.deepEqual(v.nodesFor(0, group.id), [...pages[0].querySelectorAll(group.sel)]);
    assert.equal(v.excludeVerdict(group.sel).clutter, 6 * 'Previous image'.length);
    v.setLabels(0, Object.fromEntries(v.blockLists[0].filter(b => b !== group).map(b => [b.id, 'content'])));
    assert.equal(v.excludeVerdict(group.sel).unlabelled, group.characters);
    assert.equal(v.excludeVerdict(group.sel).content, 0);
});

test('selfcheck6 through selfcheck10 prompt hashes stay frozen', () => {
    const writers = [
        'eeafd78e2da64aa0976fc3d068ba29a33706ff6803f48beb6b915c9c202693a4',
        '1b74df470d195487942f927e85ce6da7c47b4ae7c576d1a9c07b5b0117f82d04',
        '66fd74e02cd5f7603317b414a7801d31a8bbf62e86fc387dd988a585c9f945b6',
        'eb64c45219f443cefa77cc07a43a133d733b7631cacb85ddb1f047713d118381',
        'eb64c45219f443cefa77cc07a43a133d733b7631cacb85ddb1f047713d118381'
    ];
    for (let i = 6; i <= 10; i++) {
        const arm = require('../../../backend/agent-fed/self-check' + i + '.cjs');
        assert.equal(hash(arm['READ' + i + '_PROMPT']), 'e69d15d46150620df2560460b3ecff9a49500159662d2633515deb9a9dfafcb7');
        assert.equal(hash(SYSTEM_PROMPT + arm['SELFCHECK' + i + '_GUIDANCE']), writers[i - 6]);
    }
    assert.ok(!SELFCHECK11_GUIDANCE.includes('used as is'));
});

test('selfcheck6 through selfcheck10 retain the tab-strip findings', t => {
    const pages = docs(t, i => extras[i]);
    const findings = response => response.selfCheck.findings.map(f => [f.kind, f.severity]);
    for (let i = 6; i <= 10; i++) {
        const Views = require('../../../backend/agent-fed/self-check' + i + '.cjs')['SelfCheck' + i + 'Views'];
        const v = labelled(pages, label, Views);
        const stability = i >= 9 ? [['over-specific-selector', 'fix']] : [];
        const dropped = i < 10 ? [['dropped-exclude', 'fix']] : [];
        assert.deepEqual(findings(v.preview(rule([tabs]))), [['exclude-removes-content', 'check'], ...stability]);
        assert.deepEqual(findings(v.preview(rule())), [...dropped, ['clutter-kept', 'fix'], ...stability]);
    }
});

test('selfcheck11 dry runner reads five recaptures and records the selected rule and policy', async t => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-selfcheck11-'));
    t.after(() => fs.rmSync(out, { recursive: true, force: true }));
    const ids = ['r1', 'r2', 'c1', 'c2', 'c3'].map(s => 'dev-01-' + s);
    t.mock.method(FedRegistry.prototype, 'learning', () => ids);
    t.mock.method(FedRegistry.prototype, 'records', () => ids.map(id => ({ id, site: 'docs.example', sha256: hash(id) })));
    t.mock.method(FedRegistry.prototype, 'load', () => dom('<button>Decrease quantity</button>'));
    t.mock.method(require('../../../backend/agent/baselines.cjs'), 'forPages', async () => ids.map(seed));
    await runSite({ siteId: 'dev-01', host: 'docs.example', pages: [] }, 'selfcheck11',
        { split: 'dev', out, dry: true, maxTurns: 2, systemPrompt: SYSTEM_PROMPT, onEvent() {} });
    const trial = JSON.parse(fs.readFileSync(path.join(out, 'sites/dev-01/selfcheck11-trial.json')));
    assert.equal(trial.accepted, true, JSON.stringify(trial));
    assert.deepEqual(trial.learningPages, ids);
    assert.equal(trial.promptHash, hash(SYSTEM_PROMPT + SELFCHECK11_GUIDANCE));
    assert.equal(trial.history.at(-1).action, 'final-selection');
    assert.equal(trial.readingCheckAtSubmit.length, 5);
    const requests = fs.readFileSync(path.join(out, 'dry-ledger/ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.event === 'request');
    assert.deepEqual(requests.filter(r => typeof r.turn === 'string').map(r => r.turn),
        ['reading-p1', 'reading-p2', 'reading-c1', 'reading-c2', 'reading-c3']);
    assert.ok(requests.every(r => !r.paid && r.experimentPolicy === 'P4-selfcheck11'));
});

// Review 2026-12-16: disputed (conflict) text under an exclude is not clutter evidence.
test('an exclude covering disputed text is never clutter-only, even with clutter beside it', t => {
    const v = labelled(docs(t, '<div class="box"><aside class="noticebox">' + detail + '</aside><nav class="ad">' + promo + '</nav></div>'),
        (b, i) => i === 0 && b.cue.startsWith('Additional') ? 'content' : label(b));
    const box = v.excludeVerdict('.box');
    assert.ok(box.conflict > 0 && box.clutter > 0, JSON.stringify(box));
    assert.notEqual(box.kind, 'clutter-only');
    assert.equal(v.clutterOnly('.ad'), true);
});
