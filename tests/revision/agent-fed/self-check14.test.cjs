'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { JSDOM } = require('jsdom');
const { runLoop } = require('../../../backend/agent-fed/fed-loop.cjs');
const { prepareReading } = require('../../../backend/agent-fed/read-views.cjs');
const { SelfCheck13Views } = require('../../../backend/agent-fed/self-check13.cjs');
const { SelfCheck14Views, READ14_PROMPT, SELFCHECK14_GUIDANCE, SELFCHECK14_REPETITION_GUIDANCE, repeatedCharacters } = require('../../../backend/agent-fed/self-check14.cjs');
// Q18 B (owner 2026-12-20): our loop code records on each parsed rule that the agent wrote it against the
// full page view (selectorView 'full'); everything else in the submitted rule is kept exactly.
const written = r => ({ ...r, selectorView: 'full' });

const seed = () => ({ P0: { ok: true, html: '<main class="story"></main>' }, P1: { ok: false, html: '' } });
const prose = Array.from({ length: 90 }, (_, i) => 'detail' + i).join(' ');
const example = 'from package import client as service then configure the application using the default production settings and start the server';
const tabs = '<div class="tabs"><pre class="sample">' + example + '</pre><pre class="sample" hidden>' + example + '</pre></div>';
const prices = 'Qty Discount 1-9 $13.95 10-99 $12.50 100+ $10.00';
const table = '<table class="discount"><tbody><tr><td>' + prices + '</td></tr></tbody></table>';
const region = selector => ({ role: 'body', selector, multiple: false, required: true });
const rule = (selector = '.story', reveal = []) => ({ schemaVersion: 3, name: 'Guide',
    applicability: { hostname: 'docs.example', anchors: [{ selector: 'main.story', min: 1, max: 1 }] },
    regions: [region(selector)], exclude: [], reveal,
    provenance: { model: 'scripted', inductionPages: 2, createdAt: '2026-12-18T00:00:00Z' } });

function docs(t, extra = '', count = 2) {
    const doms = Array.from({ length: count }, (_, i) => new JSDOM('<!doctype html><body><main class="story"><article class="bodytext"><p>' +
        prose + '</p></article>' + (typeof extra === 'function' ? extra(i) : extra) + '</main>', { url: 'https://docs.example/story' }));
    t.after(() => doms.forEach(d => d.window.close()));
    return doms.map(d => d.window.document);
}
// 2026-12-19 (owner Q11 A): repetition parts are off by default; their tests use this subclass.
class Rep14 extends SelfCheck14Views { get repetitionChecks() { return true; } }
function labelled(pages, Views = SelfCheck14Views, decide = () => 'content') {
    const v = new Views(pages, { check: 'output', baselines: pages.map(seed) });
    v.blockLists.forEach((blocks, i) => v.setLabels(i, Object.fromEntries(blocks.map(b => [b.id, decide(b, i)]))));
    return v;
}

test('selfcheck13 findings and summaries retain their original bytes', t => {
    // Captured before the shared cue and preview hooks changed.
    const hashes = [
        'c5c39e7050b432851a49bbd7c4c91a0eecbd63c6c4ec4287dfe765f80a93308b',
        'a3a98bddff754bbf97a6f44d171bf824cff565589f6c5d21fe98c04580d3c870',
        '2c23b0e80731827c1e9d40d3e67e60e43e5963a7e1d6d96a65ec41304e2402df',
        'ac4e946553ea3267fc122bc5ea354adda7e5f34b09bed27fa8e0994409516227',
    ];
    for (const [extra, candidate] of [[tabs, rule()], [tabs, rule('.story', ['.sample'])], [table, rule('.bodytext')], ['', rule()]]) {
        const v = labelled(docs(t, extra), SelfCheck13Views);
        const { pages, selfCheck } = v.preview(candidate);
        const summaries = pages.map(p => p.readingCheck.summary);
        const bytes = JSON.stringify({ summaries, selfCheck });
        assert.ok(summaries.every(s => !('repeatedCharactersInOutput' in s)));
        assert.equal(createHash('sha256').update(bytes).digest('hex'), hashes.shift());
    }
});

test('eight-word shingles count only the repeated words, once even across overlapping windows', () => {
    const words = 'a b c d e f g hh';
    assert.equal(repeatedCharacters('a b c d e f g a b c d e f g'), 0);
    assert.equal(repeatedCharacters(words + '\n' + words.replace(' ', '   ')), 9);
    assert.equal(repeatedCharacters((words + ' iii ').repeat(3)), 24);
    assert.equal(repeatedCharacters('a '.repeat(9)), 8);
});

test('a broad tab reveal gets no hint and only the offending selector gets a fix', t => {
    const v = labelled(docs(t, tabs), Rep14);
    const before = v.preview(rule());
    assert.ok(before.accepted);
    assert.ok(before.pages.every(p => p.readingCheck.summary.repeatedCharactersInOutput === 0));
    const hidden = before.selfCheck.findings.filter(f => f.kind === 'hidden-in-region');
    assert.equal(hidden.length, 2);
    for (const f of hidden) {
        assert.deepEqual(f.items[0].selectors, []);
        assert.match(f.items[0].advice, /leave it hidden/i);
        assert.doesNotMatch(f.advice, /add a reveal/i);
    }
    const after = v.preview(rule('.story', ['.sample', '.tabs']));
    const repeated = example.replace(/ /g, '').length;
    assert.ok(after.pages.every(p => p.readingCheck.summary.repeatedCharactersInOutput === repeated));
    assert.equal(after.selfCheck.counts['reveal-repeats-text'], 1);
    const finding = after.selfCheck.findings.find(f => f.kind === 'reveal-repeats-text');
    assert.equal(finding.severity, 'fix');
    assert.equal(finding.selector, '.sample');
    assert.equal(finding.characters, 2 * repeated);
    assert.deepEqual(finding.matches, [2, 2]);
    assert.match(finding.advice, /narrower/);
});

test('final-selection rejects an unpreviewed last-turn reveal that repeats code', async t => {
    const pages = docs(t, tabs), best = rule(), worse = rule('.story', ['.sample']);
    const actions = [{ action: 'submit', rule: best }, { action: 'submit', rule: worse }];
    const ledger = { async run(r, messages) { return r.generate(messages); }, outcome() {} };
    const runner = { provider: 'scripted', async generate(messages) {
        const { blocks } = JSON.parse(messages[1].content);
        if (blocks) {
            assert.equal(messages[0].content, READ14_PROMPT);
            return { content: JSON.stringify({ labels: Object.fromEntries(blocks.map(b => [b.id, 'content'])) }) };
        }
        return { content: JSON.stringify(actions.shift()) };
    } };
    const result = await runLoop({ pages, pageCount: pages.length, runner, ledger, check: 'output', baselines: pages.map(seed),
        viewsClass: Rep14, selfcheck6: true, selectChecked: true, prepare: prepareReading, maxTurns: 1 });
    assert.deepEqual(result.rule, written(best));
    const last = result.history.at(-1);
    assert.equal(last.action, 'final-selection');
    assert.equal(last.chosen, 'earlier');
    assert.equal(last.errors.submitted, 2 * example.replace(/ /g, '').length);
    assert.equal(last.errors.earlier[0].error, 0);
    assert.match(SELFCHECK14_REPETITION_GUIDANCE, /reveal-repeats-text/);
    assert.doesNotMatch(SELFCHECK14_GUIDANCE, /reveal-repeats-text/);
    assert.match(SELFCHECK14_GUIDANCE, /content-outside-regions/);
});

test('a narrow reveal survives when a wider hint exposes too much unrelated text', t => {
    const html = '<section><div hidden class="panel short">This text explains the options for the current example.</div>' +
        '<div hidden class="panel">A much longer unrelated panel with entirely different information about other features and how to choose between them.</div></section>';
    const v = labelled(docs(t, html), Rep14);
    const finding = v.preview(rule()).selfCheck.findings.find(f => f.kind === 'hidden-in-region');
    const item = finding.items.find(x => x.cue.startsWith('This text'));
    assert.equal(item.advice, 'reveal');
    assert.deepEqual(item.selectors.map(h => h.matches), [[1, 1]]);
});

test('missing quantity discounts are counted on each page and the cue preserves prices', t => {
    const v = labelled(docs(t, table));
    const result = v.preview(rule('.bodytext'));
    const finding = result.selfCheck.findings.find(f => f.kind === 'content-outside-regions');
    assert.equal(finding.severity, 'fix');
    assert.equal(finding.hasPrice, true);
    const expected = prices.replace('100+', '#+');
    assert.equal(finding.cue, expected);
    assert.match(finding.advice, /looks like a price/);
    assert.deepEqual(finding.pages, ['p1', 'p2'].map(page => ({ page, characters: prices.length })));
    assert.deepEqual(finding.selectors[0].matches, [1, 1]);
    assert.ok(result.pages.every(p => p.readingCheck.missing[0].cue === expected));
    assert.equal(v.query('.discount')[0].matches[0].cue, expected);
    assert.equal(v.pageEvidence(0, '.discount').cue, expected);
    assert.ok(v.outline(1, undefined, 4).outline.includes(expected));
    assert.equal(v.preview(rule()).selfCheck.counts['content-outside-regions'], undefined);
});

test('hidden, excluded, isolated, disputed or too-short omissions are not outside-region fixes', t => {
    const candidate = rule('.bodytext');
    for (const [extra, change, decide] of [
        [table.replace('<table', '<table hidden')],
        [table, { exclude: ['.discount'] }],
        [i => i ? '' : table],
        [table, {}, (b, i) => b.tag === 'table' && i === 2 ? 'clutter' : 'content'],
        ['<section class="detail">Brief text</section>']
    ]) {
        const v = labelled(docs(t, extra, 3), SelfCheck14Views, decide);
        const check = v.preview({ ...candidate, ...change }).selfCheck;
        assert.ok(!check.error);
        assert.ok(!check.counts['content-outside-regions']);
    }
});

test('passing pages have no new findings even with naturally repeated prose', t => {
    const v = labelled(docs(t, '<section>' + (example + ' ').repeat(4) + '</section>'), Rep14);
    const result = v.preview(rule());
    assert.ok(result.pages.every(p => p.readingCheck.summary.repeatedCharactersInOutput > 200));
    assert.deepEqual(result.selfCheck, { findings: [], counts: {}, fix: 0 });
});

test('currency spans survive while adjacent private data and bare digits use frozen redaction', t => {
    const v = labelled(docs(t));
    for (const amount of ['$13.95', '$1,299', 'EUR 12.50', '12,50 EUR', '£5', '1.299,00 €', 'USD1299', '1299CAD']) {
        assert.equal(v.redactCue(amount), amount);
    }
    assert.equal(v.redactCue('Call 555-123-4567 or buy now $13.95'), 'Call [phone] or buy now $13.95');
    assert.equal(v.redactCue('$13.95 555-123-4567 $1,299 jane@example.org @user https://shop.example/private 12345'),
        '$13.95 [phone] $1,299 [email] [handle] shop.example #');
    assert.equal(v.redactCue('https://shop.example/$1234 x$1234@example.org @USD1234'), 'shop.example [email] [handle]');
    assert.equal(v.redactCue('12.50 10-99 11.25'), '[phone]');
    for (const phone of ['555-123-4567', '5551234567', '555 123 4567']) {
        assert.equal(v.redactCue('12,50 EUR ' + phone), '12,50 EUR [phone]');
    }
    assert.equal(v.redactCue('all 5551234567'), 'all [phone]');
    const budget = { remaining: 6 };
    assert.equal(v.cue('$13.95 now', budget), '$13.95');
    assert.equal(budget.remaining, 0);
});

test('missing descendants count toward the threshold while a kept child and a hidden child do not', t => {
    const extra = '<div class="terms">Rates<section class="discount">' + prices + '</section>' +
        '<section class="delivery">Delivery terms for all orders placed in this country.</section>' +
        '<span hidden>Secret</span></div>';
    const v = labelled(docs(t, extra));
    const candidate = rule('.bodytext');
    candidate.regions.push(region('.delivery'));
    const result = v.preview(candidate);
    const block = result.pages[0].readingCheck.missing.find(m => m.cue.startsWith('Rates'));
    assert.ok(block.characters < 20, JSON.stringify(v.blockLists[0]));
    const finding = result.selfCheck.findings.find(f => f.kind === 'content-outside-regions' && f.cue.startsWith('Rates'));
    assert.equal(finding.characters, 2 * ('Rates ' + prices).length);
    assert.match(finding.cue, /\$13\.95/);
});

test('dry selfcheck14 uses the recaptured pages and records its own guidance and scores', async t => {
    const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
    const { hash } = require('../../../backend/agent/ledger.cjs');
    const { FedRegistry, runSite } = require('../../../backend/agent-fed/fed-run.cjs');
    const { SYSTEM_PROMPT } = require('../../../backend/agent-fed/fed-loop.cjs');
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-selfcheck14-'));
    t.after(() => fs.rmSync(out, { recursive: true, force: true }));
    const ids = ['r1', 'r2', 'c1'].map(s => 'dev-01-' + s);
    t.mock.method(FedRegistry.prototype, 'learning', () => ids);
    t.mock.method(FedRegistry.prototype, 'records', () => ids.map(id => ({ id, site: 'docs.example', sha256: hash(id) })));
    t.mock.method(FedRegistry.prototype, 'load', () => new JSDOM('<body><main class="story"><p>' + prose + '</p></main>', { url: 'https://docs.example/story' }));
    t.mock.method(require('../../../backend/agent/baselines.cjs'), 'forPages', async () => ids.map(seed));
    await runSite({ siteId: 'dev-01', host: 'docs.example', pages: [] }, 'selfcheck14',
        { split: 'dev', out, dry: true, maxTurns: 2, onEvent() {} });
    const trial = JSON.parse(fs.readFileSync(path.join(out, 'sites/dev-01/selfcheck14-trial.json')));
    assert.equal(trial.accepted, true);
    assert.deepEqual(trial.learningPages, ids);
    assert.equal(trial.promptHash, hash(SYSTEM_PROMPT + SELFCHECK14_GUIDANCE));
    assert.equal(trial.history.at(-1).action, 'final-selection');
    assert.deepEqual(trial.readingCheckAtSubmit.map(c => c.summary.repeatedCharactersInOutput), [undefined, undefined, undefined]);
});

test('the reveal size limit accepts exactly three times the flagged text', t => {
    const v = labelled(docs(t, '<div class="extra" hidden>Check the optional parameters before saving the file.</div>', 3), Rep14);
    const check = v.preview(rule()).selfCheck;
    const hidden = check.findings.filter(f => f.kind === 'hidden-in-region');
    assert.equal(hidden.length, 3);
    assert.ok(hidden.every(f => f.items[0].advice === 'reveal'));
    const opened = v.preview(rule('.story', ['.extra'])).selfCheck;
    assert.ok(!opened.error && !opened.counts['hidden-in-region']);
});

test('the outside-region minimum includes 40 characters across two pages, for any content label', t => {
    const text = 'Required information';
    assert.equal(text.length, 20);
    const pages = docs(t, '<section class="detail">' + text + '</section>');
    for (const label of ['content', 'title', 'price']) {
        const v = labelled(pages, SelfCheck14Views, b => b.tag === 'section' ? label : 'content');
        const check = v.preview(rule('.bodytext')).selfCheck;
        const finding = check.findings.find(f => f.kind === 'content-outside-regions');
        assert.equal(finding.characters, 40);
        assert.equal(finding.hasPrice, false);
    }
});

test('by default (Q11 A) a broad reveal gets no repetition finding, no hint change and no repeated count', t => {
    const v = labelled(docs(t, tabs));
    const result = v.preview({ ...rule(), reveal: ['.md-code__content'] });
    assert.ok(result.pages.every(p => p.readingCheck.summary.repeatedCharactersInOutput === undefined));
    assert.ok(!result.selfCheck.findings.some(f => f.kind === 'reveal-repeats-text'));
});
