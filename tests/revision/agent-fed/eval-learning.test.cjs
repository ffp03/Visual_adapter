'use strict';
// 2026-12-17 (16d eval, owner Q1 A 2026-12-16): eval learning pages (recaptured p1/p2 as r1/r2 + extras)
// come from their own manifest under corpus-learn/eval; held-out p3-p5 can never be learning pages.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const { createHash } = require('node:crypto');
const { FedRegistry, FedLedger } = require('../../../backend/agent-fed/fed-run.cjs');
const sha = s => createHash('sha256').update(s).digest('hex');
function temp(t) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'eval-learn-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; }

function fixture(t, { split = 'eval', corpus = 'eval' } = {}) {
    const root = temp(t), learning = ['eval-01-r1', 'eval-01-r2', 'eval-01-c1', 'eval-01-c3', 'eval-01-c4'];
    const pages = learning.map(id => {
        const sourceFile = `workspace/revision/corpus-learn/${corpus}/eval-01/${id}/rendered-dom.html`, file = path.join(root, sourceFile);
        const html = `<main><h1>${id}</h1><p>text</p></main>`; fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, html);
        return { pageId: id, url: 'https://shop.example/' + id, finalUrl: 'https://shop.example/' + id, sourceFile, sha256: sha(html) };
    });
    const manifest = { schemaVersion: 1, split, sites: [{ siteId: 'eval-01', host: 'shop.example', learning, extras: learning.slice(2), pages }] };
    fs.mkdirSync(path.join(root, 'workspace/revision/corpus-learn/eval'), { recursive: true });
    const learnManifest = path.join(root, 'workspace/revision/corpus-learn/learn-manifest-eval.json');
    const write = () => fs.writeFileSync(learnManifest, JSON.stringify(manifest)); write();
    return { root, learning, pages, manifest, write, learnManifest, registry: new FedRegistry({ split: 'eval', root, learnManifest }) };
}

test('eval learning pages resolve from the eval learning manifest inside corpus-learn/eval', t => {
    const f = fixture(t);
    assert.deepEqual(f.registry.learning('eval-01'), f.learning);
    const r = f.registry.resolve('eval-01-r1');
    assert.equal(r.siteId, 'eval-01'); assert.match(r.file, /corpus-learn\/eval\/eval-01\/eval-01-r1/);
    assert.throws(() => f.registry.resolve('eval-01-r3'), /page-id-required/);
    assert.throws(() => f.registry.resolve('eval-01-c2'), /page-not-in-development-manifest/);
});

test('default eval manifest path differs from dev; a dev manifest is refused for eval', t => {
    const f = fixture(t, { split: 'dev' });
    assert.equal(new FedRegistry({ split: 'eval' }).learnManifest.endsWith('learn-manifest-eval.json'), true);
    assert.equal(new FedRegistry({ split: 'dev' }).learnManifest.endsWith('learn-manifest.json'), true);
    assert.throws(() => f.registry.learning('eval-01'), /not-development-learning-manifest/);
});

test('eval learning pages outside corpus-learn/eval, held-out pages or dev ids are refused', t => {
    const f = fixture(t, { corpus: 'dev' });
    assert.throws(() => f.registry.resolve('eval-01-r1'), /source-outside-corpus/);
    const g = fixture(t);
    g.manifest.sites[0].learning[2] = 'eval-01-p3'; g.write();
    assert.throws(() => g.registry.learning('eval-01'), /invalid-learning-pages/);
    g.manifest.sites[0].learning[2] = 'dev-01-c1'; g.write();
    assert.throws(() => g.registry.learning('eval-01'), /invalid-learning-pages/);
    assert.throws(() => new FedLedger({ split: 'eval', siteId: 'eval-01', label: 'P4-selfcheck13', root: g.root, learnManifest: g.learnManifest,
        learning: ['eval-01-r1', 'eval-01-p3'], directory: path.join(temp(t), 'ledger') }), /induction-scope/);
});

test('eval ledger allows exactly the supplied learning ids', async t => {
    const f = fixture(t);
    const fed = new FedLedger({ split: 'eval', siteId: 'eval-01', label: 'P4-selfcheck13', root: f.root, learnManifest: f.learnManifest,
        learning: f.learning, directory: path.join(temp(t), 'ledger') });
    const runner = { provider: 'scripted', async generate() { return { content: '{}' }; } };
    await fed.run(runner, [], { pageIds: f.learning, pageSourceHashes: f.registry.records(f.learning).map(p => p.sha256) });
    for (const id of ['eval-01-p3', 'eval-01-c2', 'eval-02-r1', 'dev-01-r1']) await assert.rejects(fed.run(runner, [], { pageIds: [id] }), /induction-scope/);
});

test('an eval site short of extras learns from r1/r2 (2-5 pages); a dev manifest still needs exactly 5', t => {
    const f = fixture(t);
    f.manifest.sites[0].learning = ['eval-01-r1', 'eval-01-r2']; f.write();
    assert.deepEqual(f.registry.learning('eval-01'), ['eval-01-r1', 'eval-01-r2']);
    f.manifest.sites[0].learning = ['eval-01-r1']; f.write();
    assert.throws(() => f.registry.learning('eval-01'), /invalid-learning-pages/);
    const d = fixture(t, { split: 'dev' });
    d.manifest.sites[0].siteId = 'dev-01'; d.manifest.sites[0].learning = ['dev-01-r1', 'dev-01-r2', 'dev-01-c1', 'dev-01-c2']; d.write();
    assert.throws(() => new FedRegistry({ split: 'dev', root: d.root, learnManifest: d.learnManifest }).learning('dev-01'), /invalid-learning-pages/);
});
