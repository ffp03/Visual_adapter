'use strict';
// 2026-12-17 (16d H2): selfcheck13 counts only content text an exclude would actually lose.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { SelfCheck12Views } = require('../../../backend/agent-fed/self-check12.cjs');
const { SelfCheck13Views, READ13_PROMPT, SELFCHECK13_GUIDANCE } = require('../../../backend/agent-fed/self-check13.cjs');
const { READ12_PROMPT, SELFCHECK12_GUIDANCE } = require('../../../backend/agent-fed/self-check12.cjs');

const prose = 'The article explains when to apply this procedure and how to interpret the result. '.repeat(10);
const detail = 'Additional information that must remain available for every reader.';
const seed = () => ({ P0: { ok: true, html: '<main class="story"></main>' }, P1: { ok: false, html: '' } });
function docs(t, extra) {
    const doms = [0, 1, 2].map(() => new JSDOM('<!doctype html><body><main class="story"><div><p>' + prose + '</p></div>' + extra + '</main>',
        { url: 'https://docs.example/story' }));
    t.after(() => doms.forEach(d => d.window.close()));
    return doms.map(d => d.window.document);
}
const label = b => ['p', 'section', 'h2', 'div'].includes(b.tag) ? 'content' : 'clutter';
function labelled(pages, Views) {
    const v = new Views(pages, { check: 'output', baselines: pages.map(seed) });
    v.blockLists.forEach((blocks, i) => v.setLabels(i, Object.fromEntries(blocks.map(b => [b.id, label(b)]))));
    return v;
}

test('prompts and guidance are those of selfcheck12', () => {
    assert.equal(READ13_PROMPT, READ12_PROMPT);
    assert.equal(SELFCHECK13_GUIDANCE, SELFCHECK12_GUIDANCE);
});

test('repeated tiny controls inside content headings are not content loss', t => {
    const heads = ['Install', 'Configure', 'Run', 'Upgrade'].map(h => '<h2>' + h + ' the package and its tools <span class="edit">[edit]</span></h2><p>' + detail + '</p>').join('');
    const pages = docs(t, heads);
    assert.equal(labelled(pages, SelfCheck12Views).excludeVerdict('.edit').kind, 'removes-content');
    const v = labelled(pages, SelfCheck13Views), verdict = v.excludeVerdict('.edit');
    assert.notEqual(verdict.kind, 'removes-content');
    assert.equal(verdict.content, 0);
    assert.ok(verdict.pages.every(p => p.controls === 4));
});

test('a copy of content kept elsewhere is not content loss; the only copy is', t => {
    const pages = docs(t, '<section class="detail">' + detail + '</section><div class="drawer"><p>' + detail + '</p></div>');
    assert.equal(labelled(pages, SelfCheck12Views).excludeVerdict('.drawer').kind, 'removes-content');
    const v = labelled(pages, SelfCheck13Views);
    assert.notEqual(v.excludeVerdict('.drawer').kind, 'removes-content');
    assert.equal(v.excludeVerdict('.drawer').content, 0);
    const only = labelled(docs(t, '<section class="detail">' + detail + '</section>'), SelfCheck13Views);
    assert.equal(only.excludeVerdict('.detail').kind, 'removes-content');
    assert.equal(only.excludeVerdict('.detail').content, 3 * detail.length);
});

test('symbols are not content loss', t => {
    const pages = docs(t, '<section class="detail">' + detail + ' <a class="anchor" href="#x">¶¶¶¶¶¶¶¶¶¶¶¶¶¶¶¶¶¶¶¶¶¶</a></section>');
    const v = labelled(pages, SelfCheck13Views);
    assert.equal(v.excludeVerdict('.anchor').content, 0);
    assert.notEqual(v.excludeVerdict('.anchor').kind, 'removes-content');
});

test('distinct short exercises are content, not repeated controls (dev-15 replay)', t => {
    const heads = ['y = x2', 'f(2) = 4', 'g(t) = t3', 'h(x) = 1/x', 'k(u) = u5', 'm(v) = 2v', 'p(w) = w-1', 'q(z) = 3z', 'r(s) = s/2', 'y2 = 4x'].map(h => '<h2>Work the problem and show each step <span class="ex">' + h + '</span></h2><p>' + detail + '</p>').join('');
    const v = labelled(docs(t, heads), SelfCheck13Views), verdict = v.excludeVerdict('.ex');
    assert.equal(verdict.kind, 'removes-content');
    assert.ok(verdict.content > 0);
    assert.ok(verdict.pages.every(p => p.controls === undefined));
});

test('pages where the element holds only repeated controls do not block a content-loss verdict (dev-15 replay)', t => {
    const exercises = ['y = x2', 'f(2) = 4', 'g(t) = t3', 'h(x) = 1/x', 'k(u) = u5', 'm(v) = 2v', 'p(w) = w-1', 'q(z) = 3z', 'r(s) = s/2', 'y2 = 4x'];
    const withEx = exercises.map(h => '<h2>Work the problem and show each step <span class="ex">' + h + '</span></h2><p>' + detail + '</p>').join('');
    const onlyToggles = [1, 2, 3, 4].map(() => '<h2>Work the problem and show each step</h2><p>' + detail + '</p><button class="ex">Show Solution</button>').join('');
    const doms = ['', '', ''].map((_, k) => new JSDOM('<!doctype html><body><main class="story"><div><p>' + prose + '</p></div>' + (k === 1 ? onlyToggles : withEx) + '</main>', { url: 'https://docs.example/story' }));
    t.after(() => doms.forEach(d => d.window.close()));
    const pages = doms.map(d => d.window.document);
    const v = labelled(pages, SelfCheck13Views), verdict = v.excludeVerdict('.ex');
    assert.equal(verdict.pages[1].controls, 4);
    assert.ok(verdict.pages[1].clutter > 0);
    assert.equal(verdict.kind, 'removes-content');
});
