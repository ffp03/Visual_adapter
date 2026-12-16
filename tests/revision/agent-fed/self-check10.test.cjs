'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { SelfCheck9Views, SELFCHECK9_GUIDANCE, READ9_PROMPT } = require('../../../backend/agent-fed/self-check9.cjs');
const { SelfCheck10Views, SELFCHECK10_GUIDANCE, READ10_PROMPT } = require('../../../backend/agent-fed/self-check10.cjs');

const prose = 'The article explains when to apply this procedure and how to interpret the result. '.repeat(10);
const seed = () => ({ P0: { ok: true, html: '<main class="story"></main>' }, P1: { ok: false, html: '' } });
const rule = (exclude = []) => ({ schemaVersion: 3, name: 'Article',
    applicability: { hostname: 'docs.example', anchors: [{ selector: 'main.story', min: 1, max: 1 }] },
    regions: [{ role: 'body', selector: 'main.story', multiple: false, required: true }], exclude, reveal: [],
    provenance: { model: 'scripted', inductionPages: 3, createdAt: '2026-12-16T00:00:00Z' } });
// Next.js dev-26 (2026-12-16): one page has the tab strip as its own clutter block, another has
// it inside a content paragraph. The exclude removes content there.
const extras = ['<div role="tablist"><span>TypeScript JavaScript</span></div>',
    '<section><p>Install the package with <span role="tablist">npm pnpm yarn bun</span> then run the development server command shown below.</p></section>',
    '<section><p>Install the package and run it.</p></section>'];
function views(t, Views) {
    const doms = extras.map(e => new JSDOM('<!doctype html><body><main class="story"><div><p>' + prose + '</p></div>' + e + '</main>', { url: 'https://docs.example/story' }));
    t.after(() => doms.forEach(d => d.window.close()));
    const pages = doms.map(d => d.window.document);
    const v = new Views(pages, { check: 'output', baselines: pages.map(seed) });
    v.blockLists.forEach((blocks, i) => v.setLabels(i, Object.fromEntries(blocks.map(b => [b.id, b.tag === 'p' || b.tag === 'section' ? 'content' : 'clutter']))));
    return v;
}
const kinds = response => (response.selfCheck.findings || []).map(f => f.kind);

test('selfcheck10 keeps the selfcheck9 prompts', () => {
    assert.equal(SELFCHECK10_GUIDANCE, SELFCHECK9_GUIDANCE);
    assert.equal(READ10_PROMPT, READ9_PROMPT);
});

test('an exclude reported as removing content is not reported as a dropped clutter-only exclude in selfcheck10', t => {
    for (const [Views, expectDropped] of [[SelfCheck9Views, true], [SelfCheck10Views, false]]) {
        const v = views(t, Views);
        assert.ok(kinds(v.preview(rule(['[role="tablist"]']))).includes('exclude-removes-content'));
        assert.equal(kinds(v.preview(rule([]))).includes('dropped-exclude'), expectDropped, Views.name);
    }
});

test('selfcheck10 still reports a dropped exclude that removed only clutter', t => {
    const doms = [0, 1, 2].map(() => new JSDOM('<!doctype html><body><main class="story"><div><p>' + prose + '</p></div><div class="share"><span>Share on social media</span></div></main>', { url: 'https://docs.example/story' }));
    t.after(() => doms.forEach(d => d.window.close()));
    const pages = doms.map(d => d.window.document);
    const v = new SelfCheck10Views(pages, { check: 'output', baselines: pages.map(seed) });
    v.blockLists.forEach((blocks, i) => v.setLabels(i, Object.fromEntries(blocks.map(b => [b.id, b.tag === 'p' ? 'content' : 'clutter']))));
    v.preview(rule(['div.share']));
    assert.ok(kinds(v.preview(rule([]))).includes('dropped-exclude'));
});
