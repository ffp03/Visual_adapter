'use strict';
// 2026-12-16 (16d H1 judgment): selfcheck12 changes only the reading's definitions; reading12 reads
// only the pages with references and writes no rule.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { runLoop } = require('../../../backend/agent-fed/fed-loop.cjs');
const { prepareReading } = require('../../../backend/agent-fed/read-views.cjs');
const { READ11_PROMPT, SELFCHECK11_GUIDANCE } = require('../../../backend/agent-fed/self-check11.cjs');
const { SelfCheck12Views, READ12_PROMPT, SELFCHECK12_GUIDANCE, readPrompt12 } = require('../../../backend/agent-fed/self-check12.cjs');

test('the reading prompt states the guideline definitions and keeps everything else of selfcheck11', () => {
    assert.notEqual(READ12_PROMPT, READ11_PROMPT);
    for (const words of ['status section', "the document's own copyright or licence section", 'footer', 'index', 'deprecated in a version',
        'see-also and further-reading sections', 'comparison or version tables', 'thumbnail labels', 'essential-add-on lists',
        'notices about the page itself', 'When unsure'])
        assert.ok(READ12_PROMPT.includes(words), words);
    // The old 'update or change history' clutter wording sent inline version notes to clutter (dev-24).
    assert.ok(!READ12_PROMPT.includes('update or change history'));
    const keep = line => READ11_PROMPT.split('\n').filter(l => !/^(content|clutter) = /.test(l)).map(l => l.replace(/^.*(?= A block marked inside)/, ''));
    for (const line of keep()) assert.ok(READ12_PROMPT.includes(line), line);
    assert.equal(READ12_PROMPT.split('\n').filter(l => l.startsWith('content = ')).length, 1);
    assert.equal(READ12_PROMPT.split('\n').filter(l => l.startsWith('clutter = ')).length, 1);
    assert.equal(SELFCHECK12_GUIDANCE, SELFCHECK11_GUIDANCE);
    assert.throws(() => readPrompt12('a prompt without definitions'), /read12-base-prompt-changed/);
});

test('reading-only reads the referenced pages with the new prompt and writes no rule', async t => {
    const prose = 'The article explains when to apply this procedure and how to interpret the result. '.repeat(10);
    const doms = [0, 1, 2].map(() => new JSDOM('<!doctype html><body><main class="story"><h1>Title</h1><p>' + prose +
        '</p><aside class="promo">Sign up for a newsletter about this product</aside></main>', { url: 'https://docs.example/story' }));
    t.after(() => doms.forEach(d => d.window.close()));
    const pages = doms.map(d => d.window.document), seen = [];
    const ledger = { async run(r, messages) { return r.generate(messages); }, outcome() {} };
    const runner = { provider: 'scripted', async generate(messages) {
        const body = JSON.parse(messages[1].content);
        assert.ok(body.blocks, 'only reading requests are made');
        assert.equal(messages[0].content, READ12_PROMPT);
        seen.push(body.page);
        return { content: JSON.stringify({ labels: Object.fromEntries(body.blocks.map(b => [b.id, b.tag === 'h1' ? 'title' : b.tag === 'aside' ? 'clutter' : 'content'])) }) };
    } };
    const seed = () => ({ P0: { ok: true, html: '<main class="story"></main>' }, P1: { ok: false, html: '' } });
    const result = await runLoop({ pages, pageCount: 3, runner, ledger, check: 'output', baselines: pages.map(seed),
        viewsClass: SelfCheck12Views, selfcheck6: true, prepare: prepareReading, maxTurns: 6, readingOnly: ['p1', 'p2'] });
    assert.deepEqual(seen, [1, 2]);
    assert.equal(result.accepted, false);
    assert.equal(result.reason, 'reading-only');
    assert.equal(result.accounting.requests, 2);
    assert.equal(result.turns, 0);
    assert.ok(Object.keys(result.labels[0]).length > 0 && Object.keys(result.labels[1]).length > 0);
    assert.equal(Object.keys(result.labels[2]).length, 0);
});
