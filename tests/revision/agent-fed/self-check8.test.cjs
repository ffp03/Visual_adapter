'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { hash } = require('../../../backend/agent/ledger.cjs');
const { runLoop, SYSTEM_PROMPT } = require('../../../backend/agent-fed/fed-loop.cjs');
const { FedRegistry, runSite } = require('../../../backend/agent-fed/fed-run.cjs');
const { prepareReading } = require('../../../backend/agent-fed/read-views.cjs');
const { SelfCheck6Views, READ6_PROMPT, SELFCHECK6_GUIDANCE } = require('../../../backend/agent-fed/self-check6.cjs');
const { SelfCheck7Views, READ7_PROMPT, SELFCHECK7_GUIDANCE, RECONCILE7_PROMPT } = require('../../../backend/agent-fed/self-check7.cjs');
const { SelfCheck8Views, READ8_PROMPT, SELFCHECK8_GUIDANCE } = require('../../../backend/agent-fed/self-check8.cjs');
// Q18 B (owner 2026-12-20): our loop code records on each parsed rule that the agent wrote it against the
// full page view (selectorView 'full'); everything else in the submitted rule is kept exactly.
const written = r => ({ ...r, selectorView: 'full' });

test('reader and writer prompts for selfcheck6 and selfcheck7 stay frozen', () => {
    assert.equal(hash(READ6_PROMPT), 'e69d15d46150620df2560460b3ecff9a49500159662d2633515deb9a9dfafcb7');
    assert.equal(READ7_PROMPT, READ6_PROMPT);
    assert.equal(hash(RECONCILE7_PROMPT), 'd7856fcf3a8680542c342c41db0d8e74917db0fc35320c007595988ef0c692e5');
    assert.equal(hash(SYSTEM_PROMPT + SELFCHECK6_GUIDANCE), 'eeafd78e2da64aa0976fc3d068ba29a33706ff6803f48beb6b915c9c202693a4');
    assert.equal(hash(SYSTEM_PROMPT + SELFCHECK7_GUIDANCE), '1b74df470d195487942f927e85ce6da7c47b4ae7c576d1a9c07b5b0117f82d04');
    assert.equal(READ8_PROMPT, READ7_PROMPT);
    assert.ok(SELFCHECK8_GUIDANCE.startsWith(SELFCHECK7_GUIDANCE + '\nmergedRule'));
});

const promo = 'Subscribe to our newsletter', vote = 'Was this article useful?';
const prose = 'The article explains when to apply this procedure and how to interpret the result. '.repeat(10);
const seed = () => ({ P0: { ok: true, html: '<main class="story"></main>' }, P1: { ok: false, html: '' } });
function dom(i, extra = '') {
    const { JSDOM } = require('jsdom');
    return new JSDOM(`<!doctype html><body><main class="story"><h1>Story ${i}</h1><div class="cost">Price $30</div>
        <div class="message"><p>${prose}<span class="${i === 2 ? 'detail' : 'note'}">Important detail</span></p></div>
        <aside class="promo">${promo}</aside><div class="vote-widget">${vote}</div>${extra}</main>`,
        { url: 'https://docs.example/story' });
}
function docs(t) {
    const doms = [0, 1, 2].map(i => dom(i));
    t.after(() => doms.forEach(d => d.window.close()));
    return doms.map(d => d.window.document);
}
const labels = blocks => Object.fromEntries(blocks.map(b => [b.id, b.tag === 'h1' ? 'title' : b.sel === 'div.cost' ? 'price'
    : ['aside.promo', 'div.vote-widget'].includes(b.sel) ? 'clutter' : 'content']));
const rule = (exclude = []) => ({ schemaVersion: 3, name: 'Article', applicability: { hostname: 'docs.example', anchors: [{ selector: 'main.story', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.story', multiple: false, required: true }], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: 3, createdAt: '2026-12-16T00:00:00Z' } });

test('selfcheck8 dry run reads recaptures without reconciling different uses of a shared selector', async t => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'dry-selfcheck8-'));
    t.after(() => fs.rmSync(out, { recursive: true, force: true }));
    const ids = ['r1', 'r2', 'c1', 'c2', 'c3'].map(s => 'dev-01-' + s);
    t.mock.method(FedRegistry.prototype, 'learning', () => ids);
    t.mock.method(FedRegistry.prototype, 'records', () => ids.map(id => ({ id, site: 'docs.example', sha256: hash(id) })));
    t.mock.method(FedRegistry.prototype, 'load', id => dom(ids.indexOf(id),
        '<div class="tools">Next steps</div><div class="tools">Share this article</div>'));
    t.mock.method(require('../../../backend/agent/baselines.cjs'), 'forPages', async () => ids.map(seed));
    await runSite({ siteId: 'dev-01', host: 'docs.example', pages: [] }, 'selfcheck8',
        { split: 'dev', out, dry: true, maxTurns: 2, systemPrompt: SYSTEM_PROMPT, onEvent() {} });
    const trial = JSON.parse(fs.readFileSync(path.join(out, 'sites/dev-01/selfcheck8-trial.json')));
    assert.equal(trial.accepted, true, JSON.stringify(trial));
    assert.deepEqual(trial.learningPages, ids);
    assert.equal(trial.promptHash, hash(SYSTEM_PROMPT + SELFCHECK8_GUIDANCE));
    assert.ok(!trial.history.some(h => h.turn === 'reading-reconcile'));
    for (const page of trial.labels) {
        assert.ok(Object.values(page).some(b => b.cue === 'Next steps' && b.label === 'content'));
        assert.ok(Object.values(page).some(b => b.cue === 'Share this article' && b.label === 'clutter'));
    }
    const requests = fs.readFileSync(path.join(out, 'dry-ledger/ledger.jsonl'), 'utf8').trim().split('\n').map(JSON.parse).filter(e => e.event === 'request');
    assert.deepEqual(requests.filter(r => typeof r.turn === 'string').map(r => r.turn),
        ['reading-p1', 'reading-p2', 'reading-c1', 'reading-c2', 'reading-c3']);
    assert.ok(requests.every(r => !r.paid && r.experimentPolicy === 'P4-selfcheck8'));
});

test('offer unions earlier clutter-only excludes and current safe hints without counting overlapping matches twice', t => {
    const pages = docs(t), views = new SelfCheck8Views(pages, { check: 'output', baselines: pages.map(seed) });
    views.blockLists.forEach((blocks, i) => views.setLabels(i, labels(blocks)));
    const unsafe = ['.promo, p', '.promo, h1', '.promo, .cost', '.promo, .detail'];
    const rejected = views.preview(rule(['main.story > aside', ...unsafe, 'main.story']));
    assert.equal(rejected.accepted, false);
    views.preview(rule(['.promo']));
    const current = rule(['.unused']), { selfCheck } = views.preview(current);
    assert.ok(selfCheck.findings.some(f => f.kind === 'dropped-exclude' && f.selector === '.promo'));
    const widget = selfCheck.findings.find(f => f.kind === 'clutter-kept' && f.sel === 'div.vote-widget');
    assert.equal(widget.severity, 'fix');
    const offer = selfCheck.mergedRule;
    assert.deepEqual(offer.selectorsAdded.slice(0, 2), ['main.story > aside', '.promo']);
    assert.ok(widget.safeExcludes.every(h => offer.selectorsAdded.includes(h.selector)));
    assert.ok([...unsafe, 'main.story'].every(s => !offer.selectorsAdded.includes(s)));
    assert.equal(offer.clutterCharactersRemoved, 3 * (promo.length + vote.length));
    assert.deepEqual(current, rule(['.unused']));
    assert.deepEqual(offer.rule, rule(['.unused', ...new Set(offer.selectorsAdded)]));
    assert.ok(!Object.hasOwn(views.preview(offer.rule).selfCheck, 'mergedRule'));
});

const preview = rule => ({ action: 'preview', rule }), submit = rule => ({ action: 'submit', rule });
async function write(t, actions, viewsClass = SelfCheck8Views) {
    const pages = docs(t), observations = [];
    const ledger = { async run(r, messages) { return r.generate(messages); }, outcome() {} };
    const runner = { provider: 'scripted', async generate(messages) {
        const data = JSON.parse(messages[1].content);
        if (data.blocks) return { content: JSON.stringify({ labels: labels(data.blocks) }) };
        observations.push(JSON.parse(messages.at(-1).content));
        const action = actions.shift();
        if (action instanceof Error) throw action;
        return { content: JSON.stringify(typeof action === 'function' ? action(observations.at(-1)) : action) };
    } };
    const result = await runLoop({ pages, pageCount: pages.length, runner, ledger, check: 'output', baselines: pages.map(seed),
        viewsClass, selfcheck6: true, prepare: prepareReading, retryIncomplete: true });
    assert.equal(result.accepted, true, JSON.stringify(result.history));
    return { result, observations };
}

const a = rule(['.promo', '.vote-widget']), b = rule(['aside.promo', '.vote-widget']);
test("ping-pong returns the submitted rule's last dropped-exclude check once and honors a repeated submit", async t => {
    const reordered = Object.fromEntries(Object.entries(b).reverse());
    const { result, observations } = await write(t, [preview(a), preview(b), preview(a), submit(reordered), submit(b)]);
    assert.equal(result.turns, 5);
    assert.equal(result.history.at(-2).outcome, 'previewed-submit-returned');
    const check = observations.at(-1).response.selfCheck;
    assert.deepEqual(check, observations[2].response.selfCheck);
    assert.ok(check.findings.some(f => f.kind === 'dropped-exclude' && f.selector === '.promo'));
    assert.ok(!check.findings.some(f => f.kind === 'clutter-kept'));
    assert.deepEqual(check.mergedRule.selectorsAdded, ['.promo']);
    assert.equal(check.mergedRule.clutterCharactersRemoved, 0);
    assert.deepEqual(result.rule, written(b));
});

test('a returned check offers later excludes too and the writer can submit the union explicitly', async t => {
    const left = rule(['.promo']), right = rule(['main.story > div.vote-widget']);
    const takeOffer = ({ response }) => submit(response.selfCheck.mergedRule.rule);
    const repeat = ({ actionLog }) => submit(JSON.parse(actionLog.at(-1)).rule);
    const { result, observations } = await write(t, [preview(left), preview(right), submit(left), takeOffer, repeat]);
    const original = observations[1].response.selfCheck, replay = observations[3].response.selfCheck;
    assert.deepEqual(replay.findings, original.findings);
    assert.ok(!original.mergedRule.selectorsAdded.includes(right.exclude[0]));
    assert.ok(replay.mergedRule.selectorsAdded.includes(right.exclude[0]));
    assert.equal(replay.mergedRule.clutterCharactersRemoved, 3 * vote.length);
    assert.deepEqual(result.rule, replay.mergedRule.rule);
    assert.equal(result.history.at(-2).outcome, 'unpreviewed-submit-returned');
});

test('the last preview supersedes stale fixes and an offer alone does not return a submit', async t => {
    const { result, observations } = await write(t, [preview(a), preview(b), preview(b), submit(b)]);
    assert.equal(result.turns, 4);
    assert.ok(observations[3].response.selfCheck.mergedRule);
    assert.ok(!observations[3].response.selfCheck.findings.some(f => f.kind === 'dropped-exclude'));
});

test('an unpreviewed submit contributes to later offers and a safe widget fix returns once', async t => {
    const current = rule(['.promo']);
    const { result, observations } = await write(t, [submit(a), preview(current), preview(current), submit(current), submit(current)]);
    assert.equal(result.history.filter(h => h.outcome === 'unpreviewed-submit-returned').length, 1);
    assert.equal(result.history.filter(h => h.outcome === 'previewed-submit-returned').length, 1);
    const check = observations.at(-1).response.selfCheck;
    assert.ok(!check.findings.some(f => f.kind === 'dropped-exclude'));
    assert.ok(check.findings.some(f => f.kind === 'clutter-kept' && f.safeExcludes.length));
    assert.ok(check.mergedRule.selectorsAdded.includes('.vote-widget'));
    assert.equal(result.turns, 5);
    assert.deepEqual(result.rule, written(current));
});

test('distinct rules can each return once, sharing the seventh request even with a retry', async t => {
    const c = rule(), { result, observations } = await write(t, [preview(a), preview(b), preview(a), preview(c),
        submit(b), submit(a), Error('provider-incomplete-action'), submit(c)]);
    assert.equal(result.turns, 7);
    assert.equal(observations.length, 8);
    assert.equal(result.history.filter(h => h.outcome === 'previewed-submit-returned').length, 2);
    assert.equal(observations[6].mustSubmit, true);
    assert.equal(observations[6].remainingTurns, 1);
    assert.deepEqual(result.rule, written(c));
});

test('selfcheck6 and selfcheck7 still accept previewed rules with outstanding fixes directly', async t => {
    for (const Views of [SelfCheck6Views, SelfCheck7Views]) {
        const { result, observations } = await write(t, [preview(a), preview(b), submit(b)], Views);
        assert.equal(result.turns, 3);
        const check = observations.at(-1).response.selfCheck;
        assert.ok(check.findings.some(f => f.kind === 'dropped-exclude'));
        assert.ok(!Object.hasOwn(check, 'mergedRule'));
    }
});
