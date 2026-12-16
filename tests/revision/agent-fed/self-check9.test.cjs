'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { JSDOM } = require('jsdom');
const v3 = require('../../../extension/procedure-v3.js');
const { hash } = require('../../../backend/agent/ledger.cjs');
const { SYSTEM_PROMPT } = require('../../../backend/agent-fed/fed-loop.cjs');
const { FedRegistry, runSite } = require('../../../backend/agent-fed/fed-run.cjs');
const { READ6_PROMPT, SELFCHECK6_GUIDANCE } = require('../../../backend/agent-fed/self-check6.cjs');
const { READ7_PROMPT, SELFCHECK7_GUIDANCE } = require('../../../backend/agent-fed/self-check7.cjs');
const { SelfCheck8Views, READ8_PROMPT, SELFCHECK8_GUIDANCE } = require('../../../backend/agent-fed/self-check8.cjs');
const { SelfCheck9Views, READ9_PROMPT, SELFCHECK9_GUIDANCE, shortestSelector } = require('../../../backend/agent-fed/self-check9.cjs');

test('selfcheck9 extends the frozen prompts by one writer sentence', () => {
    for (const prompt of [READ6_PROMPT, READ7_PROMPT, READ8_PROMPT, READ9_PROMPT])
        assert.equal(hash(prompt), 'e69d15d46150620df2560460b3ecff9a49500159662d2633515deb9a9dfafcb7');
    assert.equal(hash(SYSTEM_PROMPT + SELFCHECK6_GUIDANCE), 'eeafd78e2da64aa0976fc3d068ba29a33706ff6803f48beb6b915c9c202693a4');
    assert.equal(hash(SYSTEM_PROMPT + SELFCHECK7_GUIDANCE), '1b74df470d195487942f927e85ce6da7c47b4ae7c576d1a9c07b5b0117f82d04');
    assert.equal(hash(SYSTEM_PROMPT + SELFCHECK8_GUIDANCE), '66fd74e02cd5f7603317b414a7801d31a8bbf62e86fc387dd988a585c9f945b6');
    assert.equal(SELFCHECK9_GUIDANCE, SELFCHECK8_GUIDANCE + '\nover-specific-selector means drop the extra classes; use the shorter selector given.');
});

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
function labelled(pages, Views = SelfCheck9Views) {
    const views = new Views(pages, { check: 'output', baselines: pages.map(seed) });
    views.blockLists.forEach((blocks, i) => views.setLabels(i, Object.fromEntries(blocks.map(b =>
        [b.id, b.tag === 'p' || b.tag === 'section' ? 'content' : 'clutter']))));
    return views;
}

const addons = '<convx-addons class="convx__addons convx__addons_usa">Accessory offers</convx-addons>';
const long = 'convx-addons.convx__addons.convx__addons_usa', short = 'convx-addons.convx__addons';
test('shortening preserves exact matches on every learning page, including required tags and classes', t => {
    const pages = docs(t, i => addons + (i === 2 ? '<convx-addons>Specs</convx-addons><span class="promo">Keep</span>' : '') +
        '<div class="promo show active is-enabled has-icon slot3 sc-gplwNw kNhQlQ flex" id="sale" data-name="a.b">Offer</div>');
    assert.equal(shortestSelector(long, pages.slice(0, 2)), 'convx-addons');
    assert.equal(shortestSelector(long, pages), short);
    assert.equal(shortestSelector('div.promo.show.active.is-enabled.has-icon.slot3.sc-gplwNw.kNhQlQ.flex', pages), 'div.promo');
    assert.equal(shortestSelector('div#sale.promo.show', pages), '#sale');
    assert.equal(shortestSelector('div.promo[data-name="a.b"]', pages), '[data-name="a.b"]');
    for (const s of ['main > div.promo', 'div.promo, p', 'div.promo:not(.hidden)', 'div.promo['])
        assert.equal(shortestSelector(s, pages), s);
});

test('readings, surplus and safe hints use the short selector, and the merge replaces only excludes', t => {
    const pages = docs(t, addons + '<convx-addons>Second widget</convx-addons><div class="subscribe active">Newsletter</div>');
    const views = labelled(pages);
    assert.equal(labelled(pages, SelfCheck8Views).blockLists[0].find(b => b.cue === 'Accessory offers').sel, long);
    for (const blocks of views.blockLists) assert.equal(blocks.find(b => b.cue === 'Accessory offers').sel, short);
    const first = views.preview(rule());
    assert.equal(first.pages[0].readingCheck.surplus.find(b => b.cue === 'Accessory offers').sel, short);
    const widget = first.selfCheck.findings.find(f => f.kind === 'clutter-kept' && f.sel === short);
    assert.ok(widget.safeExcludes.some(h => h.selector === short));
    assert.ok(widget.safeExcludes.every(h => !h.selector.includes('_usa')));
    const current = rule([long]), response = views.preview(current), check = response.selfCheck;
    assert.deepEqual(check.findings.filter(f => f.kind === 'over-specific-selector').map(f => [f.severity, f.selector, f.shorter]),
        [['fix', long, short], ['fix', 'main.story', 'main']]);
    assert.equal(check.counts['over-specific-selector'], 2);
    assert.deepEqual(check.mergedRule.rule, rule([short, ...check.mergedRule.selectorsAdded]));
    assert.ok(check.mergedRule.selectorsAdded.includes('.subscribe'));
    assert.deepEqual(current, rule([long]));
    assert.ok(views.reviewPreviewedSubmit(current, response).selfCheck.mergedRule.rule.exclude.includes(short));
    assert.ok(!views.preview(check.mergedRule.rule).selfCheck.findings.some(f => f.kind === 'dropped-exclude'));
});

test('grouped widget names shorten without changing membership or duplicate counts', t => {
    const pages = docs(t, '<div class="entry">' + prose.slice(0, 240) + addons + addons + '</div>');
    const views = labelled(pages);
    for (const [i, blocks] of views.blockLists.entries()) {
        const group = blocks.find(b => b.count === 2);
        assert.equal(group.sel, 'convx-addons');
        assert.equal(group.characters, 2 * 'Accessory offers'.length);
        assert.deepEqual(views.nodesFor(i, group.id), [...pages[i].querySelectorAll(group.sel)]);
    }
});

test('mergedRule ranks by newly removed clutter, skips covered aliases and descendants, and adds at most twelve', t => {
    const names = Array.from('abcdefghijklmn', c => 'promo-' + c);
    const pages = docs(t, '<div class="old"><span class="inside">Already removed</span></div>' +
        names.map((name, i) => '<div class="' + name + '">Offer ' + 'x'.repeat(i + 1) +
            (i === 13 ? '<form class="jdgm-form">Review</form>' : '') + '</div>').join(''));
    const views = labelled(pages);
    views.preview(rule(['.old', '.inside', 'form.jdgm-form', 'div[class~="promo-n"]', 'main > div.promo-n', ...names.map(n => '.' + n)]));
    const offer = views.preview(rule(['.old'])).selfCheck.mergedRule;
    const expected = names.slice(2).reverse().map(n => '.' + n);
    assert.deepEqual(offer.selectorsAdded, expected);
    assert.deepEqual(offer.rule.exclude, ['.old', ...expected]);
    assert.equal(offer.clutterCharactersRemoved, pages.reduce((n, d) => n + expected.reduce((s, sel) =>
        s + d.querySelector(sel).textContent.length, 0), 0));
    assert.equal(views.mergedRule(rule(['.old', ...names.map(n => '.' + n)]), []), undefined);
});

test('equal-size nested hints prefer the wrapper and coverage must hold on every page', t => {
    const pages = docs(t, i => '<div class="jdgm-form-wrapper"><form class="jdgm-form">Leave a review</form></div>' +
        '<div class="previous"><span class="notice">Already removed</span></div>' +
        (i === 2 ? '<div class="notice">Extra offer</div>' : ''));
    const views = labelled(pages);
    const safeExcludes = ['form.jdgm-form', 'div[class~="jdgm-form-wrapper"]', 'div.jdgm-form-wrapper', '.notice']
        .map(selector => ({ selector }));
    const offer = views.mergedRule(rule(['.previous']), [{ kind: 'clutter-kept', severity: 'fix', safeExcludes }]);
    assert.deepEqual(offer.selectorsAdded, ['.jdgm-form-wrapper', '.notice']);
    assert.equal(offer.clutterCharactersRemoved, 3 * 'Leave a review'.length + 'Extra offer'.length);
});

const question = 'Which tools do I need to replace my keyboard safely?';
const faq = '<section id="ComponentSectionFaqs-product"><h3><button aria-expanded="true"><span>' + question +
    '</span></button></h3><button value="private">Buy now</button></section>';
test('rendered HTML keeps FAQ questions and only selfcheck9 counts their removal as content loss', t => {
    const pages = docs(t, faq), selector = '#ComponentSectionFaqs-product', exclude = rule([selector]);
    const output = v3.render(pages[0], rule());
    assert.equal(output.querySelector('h3 button').textContent, question);
    assert.ok(!v3.text(output).includes(question));
    assert.ok(!v3.render(pages[0], exclude).textContent.includes(question));
    const old = labelled(pages, SelfCheck8Views);
    assert.ok(!old.preview(exclude).selfCheck.findings.some(f => f.kind === 'exclude-removes-content'));
    const views = labelled(pages), block = views.blockLists[0].find(b => b.tag === 'section');
    assert.equal(block.cue, question);
    assert.equal(block.characters, question.length);
    assert.equal(views.covered(0, selector, 'content')[0].characters, question.length);
    const retained = views.preview(rule()).pages[0];
    assert.equal(retained.readingCheck.summary.contentKeptShare, 1);
    assert.equal(retained.output.find(b => b.tag === 'h3').cue, question);
    const result = views.preview(exclude), loss = result.selfCheck.findings.find(f => f.kind === 'exclude-removes-content');
    assert.equal(loss.severity, 'fix');
    assert.equal(loss.characters, question.length);
    assert.ok(loss.pages.every(p => p.content === question.length && p.removed === question.length));
    assert.equal(result.pages[0].readingCheck.missing[0].characters, question.length);
});

test('disclosure text includes ARIA triggers and heading, summary and term buttons, without form values', t => {
    const pages = docs(t, '<section>FAQs <button aria-controls="answer">One?</button> <button aria-expanded="false">Two?</button> ' +
        '<h6><button>Three?</button></h6> <details><summary><button>Four?</button></summary></details> ' +
        '<dl><dt><button>Five?</button></dt></dl><button>Buy now</button><textarea>private</textarea></section>');
    assert.equal(labelled(pages, SelfCheck8Views).blockLists[0].find(b => b.tag === 'section').characters, 4);
    const views = labelled(pages), expected = 'FAQs One? Two? Three? Four? Five?';
    assert.equal(views.blockLists[0].find(b => b.tag === 'section').cue, expected);
    assert.equal(views.covered(0, 'section')[0].characters, expected.length);
    assert.equal(views.preview(rule(['section'])).selfCheck.findings.find(f => f.kind === 'exclude-removes-content').characters, expected.length);
});

test('selfcheck9 dry runner reads all five recaptures and uses the new policy without reconciliation', async t => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-selfcheck9-'));
    t.after(() => fs.rmSync(out, { recursive: true, force: true }));
    const ids = ['r1', 'r2', 'c1', 'c2', 'c3'].map(s => 'dev-01-' + s);
    t.mock.method(FedRegistry.prototype, 'learning', () => ids);
    t.mock.method(FedRegistry.prototype, 'records', () => ids.map(id => ({ id, site: 'docs.example', sha256: hash(id) })));
    t.mock.method(FedRegistry.prototype, 'load', () => dom(faq));
    t.mock.method(require('../../../backend/agent/baselines.cjs'), 'forPages', async () => ids.map(seed));
    await runSite({ siteId: 'dev-01', host: 'docs.example', pages: [] }, 'selfcheck9',
        { split: 'dev', out, dry: true, maxTurns: 2, systemPrompt: SYSTEM_PROMPT, onEvent() {} });
    const trial = JSON.parse(fs.readFileSync(path.join(out, 'sites/dev-01/selfcheck9-trial.json')));
    assert.equal(trial.accepted, true, JSON.stringify(trial));
    assert.deepEqual(trial.learningPages, ids);
    assert.equal(trial.promptHash, hash(SYSTEM_PROMPT + SELFCHECK9_GUIDANCE));
    assert.ok(trial.labels.every(page => Object.values(page).some(b => b.cue === question)));
    const requests = fs.readFileSync(path.join(out, 'dry-ledger/ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.event === 'request');
    assert.deepEqual(requests.filter(r => typeof r.turn === 'string').map(r => r.turn),
        ['reading-p1', 'reading-p2', 'reading-c1', 'reading-c2', 'reading-c3']);
    assert.ok(requests.every(r => !r.paid && r.experimentPolicy === 'P4-selfcheck9'));
});
