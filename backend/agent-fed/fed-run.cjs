'use strict';
// Milestone 16b/16c runner (2026-12-12): generate site rules on pages p1+p2 of each site
// with the frozen v6 agent ("ctl") or an experimental arm. The read arm (2026-12-14)
// reads both pages separately before writing. Apply each rule to held-out pages p3-p5 as
// the v6 evaluation did (v3.useTime, check 'output', basic reader P0 when the rule does not apply).
// Outputs: <out>/out/<pageId>__P4-<arm>.html, <out>/rows.jsonl, <out>/sites/<siteId>/<arm>-trial.json.
//
// It does not use the evaluation freeze pipeline (eval-run.cjs): the v6 freeze no longer verifies
// in this tree (files were added to backend/agent after it), and this is an experiment, not a
// replacement of the frozen results. The frozen prompt, manifest and page bytes are still checked
// by hash. All model calls use the shared Ledger with the limits recorded in APPROVED below.
//   node backend/agent-fed/fed-run.cjs --split=dev|eval --sites=a,b --arms=ctl,fed,read --out=DIR
//        [--concurrency=1] [--deadline=ISO] [--dry]   (--dry: scripted runner, no model calls)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const v3 = require('../../extension/procedure-v3.js');
const { PageRegistry, ROOT, sameHostname } = require('../agent/pages.cjs');
const { Ledger, BoundaryError } = require('../agent/ledger.cjs');
const baseline = require('../agent/baselines.cjs');
const { Views } = require('../agent/outline.cjs');
const { runLoop, SYSTEM_PROMPT } = require('./fed-loop.cjs');
const { FedViews, FED_GUIDANCE } = require('./fed-views.cjs');
const { ReadViews, Read2Views, SynthViews, SYNTH_GUIDANCE, Synth2Views, Synth3Views, CrossViews, Cross2Views, Cross3Views, SYNTH2_GUIDANCE, READ3_PROMPT, prepareReading, READ_PROMPT, READ_GUIDANCE, READ2_PROMPT, READ2_GUIDANCE } = require('./read-views.cjs');
const { SelfCheckViews, SELFCHECK_GUIDANCE, SELFCHECK5_GUIDANCE } = require('./self-check.cjs');
const { SelfCheck6Views, READ6_PROMPT, SELFCHECK6_GUIDANCE } = require('./self-check6.cjs');
const { SelfCheck7Views, READ7_PROMPT, RECONCILE7_PROMPT, SELFCHECK7_GUIDANCE } = require('./self-check7.cjs');
const { SelfCheck8Views, READ8_PROMPT, SELFCHECK8_GUIDANCE } = require('./self-check8.cjs');
const { SelfCheck9Views, READ9_PROMPT, SELFCHECK9_GUIDANCE } = require('./self-check9.cjs');
const { SelfCheck10Views, READ10_PROMPT, SELFCHECK10_GUIDANCE } = require('./self-check10.cjs');
const { SelfCheck11Views, READ11_PROMPT, SELFCHECK11_GUIDANCE } = require('./self-check11.cjs');
const { SelfCheck12Views, READ12_PROMPT, SELFCHECK12_GUIDANCE } = require('./self-check12.cjs');
const { SelfCheck13Views, SELFCHECK13_GUIDANCE } = require('./self-check13.cjs');
const { SelfCheck14Views, SELFCHECK14_GUIDANCE } = require('./self-check14.cjs');
const { LayoutViews, LAYOUT_GUIDANCE } = require('./layout-views.cjs');
// Block-judging arm (2026-12-13): the agent labels blocks, code compiles the rule (judge-loop.cjs).
const judge = () => require('./judge-loop.cjs');
// Layout arm: screenshot blocks per page from <layouts>/<pageId>-tiles.jsonl (qwen_layout.py).
function loadLayout(dir, pageId) {
    const file = path.join(dir, pageId + '-tiles.jsonl');
    if (!fs.existsSync(file)) throw Error('layout-missing:' + pageId);
    const tiles = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)).sort((a, b) => a.tile - b.tile);
    const last = tiles[tiles.length - 1];
    return { blocks: tiles.flatMap(t => t.blocks || []), height: last ? last.top + last.height : null, tiles: tiles.length, unreadTiles: tiles.filter(t => !t.parsed).length };
}

const APPROVED = Object.freeze({ dollars: 13.82, requests: 6087, dev: 3881, note: 'owner 2026-12-21 Q22 A: finish the full-view trial on the 7 sites cut by the cap, hard cap $0.25 over the $13.577 spent (runner limit $13.82; $14 total cap unchanged); requests unchanged (159 dev left, ~85 needed); earlier: owner 2026-12-21 Q21 B: full-view trial on the 10 new tuning sites with a hard cap of $0.30 over the $13.30 spent (runner limit lowered from $14.00 to $13.60 for this run; the $14 total cap is unchanged), +100 requests (dev share +100) so the request envelope does not cut the run before the dollar cap; earlier: owner 2026-12-17 Q5 A: the 40-site eval with selfcheck13 under a total API cap of $14 (+$2.30 to $14.00, +550 requests, eval share; expected spend $1.20-2.00, the rest is room for worst-case reservations, not a plan to spend it); earlier: owner 2026-12-16 Q1 A (total API budget $13, no API until the work calls for it): +$1.80 to $11.70, +500 requests (dev share +500) for the reading12 check on the 30 dev sites (~60 requests) and one selfcheck12 run on the 22 tuning sites; earlier: owner 2026-12-16 (standing: paid runs within the $10 without asking): +$0.10 to $9.90 so worst-case reservations let the 2 refused check sites (NHS, CTAN) run; earlier: +$0.35 to $9.80, +200 requests (dev share +200) for selfcheck9 on 8 tuning + 8 check sites; earlier: +$0.05 to $9.45, +200 requests (dev share +200) for selfcheck7 on 8 tuning + 8 check sites; earlier: +$0.48 to $9.40 for selfcheck6 on the 8 check sites; earlier: +$1.20 to $8.92, +350 requests (dev share +350) for selfcheck6 on the 22 tuning sites (within the $10, no new ask); owner 2026-12-16 (after journal 19, chose A): "you still under the ten dollar budget ... keep running without asking me again": +$1.00 to $7.72 (within the $10) for selfcheck5 on the 8 check and 12 older tuning sites; owner 2026-12-15 "grow the dev set to match the eval mix. you can go ahead with $10 budget on api" (16e): baselines ctl + cross2 on the 18 new development sites, +700 requests (dev share +700) / +$2.00 to $6.72 (staged within the $10; estimate ~$0.8 from the ledger per-site cost); owner 2026-12-15 "r" (after journal 13): cross2 on the 40 evaluation sites, +300 requests (eval share) / +$0.30 to $4.72; owner 2026-12-14 (after journal 12): up to 3 literature methods x 3 iterations, model calls approved: +750 requests (dev share +750), dollars unchanged (fits the $4.42 cap); owner 2026-12-14 "r": +80 requests / +$0.15 (dev share +80) for the reading-check trial; owner 2026-12-12 "a": +300 requests, +$2 over 2,057 / $2.26 (dev share 100, +25 on 2026-12-13 to finish the owner-approved ~40-request block-judging trial, +5 on 2026-12-13 owner "a" forum rerun)' });
const FREEZE = 'workspace/revision/freeze/evaluation-freeze.json';
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

class FedRegistry extends PageRegistry {
    // 2026-12-17 (16d eval, owner Q1 A 2026-12-16): the eval split has its own learning manifest
    // (recaptured p1/p2 as r1/r2 + extras c1-c9 under corpus-learn/eval); held-out p3-p5 stay frozen.
    constructor({ split, root = ROOT, learnManifest = split === 'eval' ? 'workspace/revision/corpus-learn/learn-manifest-eval.json' : 'workspace/revision/corpus-learn/learn-manifest.json' } = {}) {
        super({ root }); this.split = split; this.learnManifest = path.resolve(this.root, learnManifest);
    }
    get learnPrefix() { return this.split === 'eval' ? 'eval' : 'dev'; }
    // 2026-12-16 (16d option A, 5 learning pages): extra captures have their own
    // manifest and realpath boundary; the frozen p1/p2 resolver stays authoritative.
    learningManifest() {
        const bytes = fs.readFileSync(this.learnManifest), manifest = JSON.parse(bytes);
        if (manifest.schemaVersion !== 1 || manifest.split !== this.learnPrefix || !Array.isArray(manifest.sites)) throw Error('not-development-learning-manifest');
        return { manifest, manifestHash: sha(bytes) };
    }
    extras(siteId) {
        if (this.split === 'eval') return [];
        const sites = this.learningManifest().manifest.sites.filter(s => s.siteId === siteId);
        if (!sites.length) return [];
        const ids = sites[0].extras || [];
        if (sites.length !== 1 || !Array.isArray(ids) || ids.length > 3 || new Set(ids).size !== ids.length ||
            ids.some(id => !/^dev-\d\d-c[1-9]$/.test(id) || !id.startsWith(siteId + '-c'))) throw Error('invalid-extra-learning-pages');
        return [...ids];
    }
    // 2026-12-16 (16d debugging, owner): selfcheck6 through selfcheck11 opt into recaptured
    // seeds. Old arms still take frozen p1/p2 and the original extras list.
    learning(siteId) {
        const sites = this.learningManifest().manifest.sites.filter(s => s.siteId === siteId);
        if (sites.length !== 1) throw Error('invalid-learning-pages');
        const ids = sites[0].learning;
        if (ids === undefined) return [siteId + '-p1', siteId + '-p2', ...this.extras(siteId)];
        // 2026-12-17: eval sites may have fewer than 3 usable extras (none discovered or captured: Logitech);
        // they learn from what they have, at least r1/r2. Dev manifests still need exactly 5.
        const minPages = this.split === 'eval' ? 2 : 5;
        if (!Array.isArray(ids) || ids.length < minPages || ids.length > 5 || new Set(ids).size !== ids.length || ids.some(id =>
            typeof id !== 'string' || !id.startsWith(siteId + '-') || !new RegExp(`^${this.learnPrefix}-\\d\\d-(?:r[12]|p[12]|c[1-9])$`).test(id))) throw Error('invalid-learning-pages');
        return [...ids];
    }
    resolve(id, policy) {
        policy = this.split === 'eval' ? 'eval' : (policy || 'dev');
        const pre = policy === 'eval' ? 'eval' : policy === 'dev' ? 'dev' : null;
        if (!pre || typeof id !== 'string' || !new RegExp(`^${pre}-\\d\\d-[cr]\\d$`).test(id)) return super.resolve(id, policy);
        if (!new RegExp(`^${pre}-\\d\\d-(?:c[1-9]|r[12])$`).test(id)) throw Error('development-page-id-required');
        const { manifest, manifestHash } = this.learningManifest();
        const found = manifest.sites.flatMap(s => (s.pages || []).filter(p => p.pageId === id).map(p => ({ p, s })));
        if (found.length !== 1) throw Error('page-not-in-development-manifest:' + id);
        const { p, s } = found[0], url = p.finalUrl || p.url;
        if (s.siteId !== id.slice(0, -3) || !s.siteId.startsWith(pre + '-')) throw Error('learning-page-site-mismatch:' + id);
        if (!url || !s.host || !sameHostname(new URL(url).hostname, s.host)) throw Error('development-page-left-host:' + id);
        const raw = p.sourceFile, fromRoot = path.resolve(this.root, raw), fromManifest = path.resolve(path.dirname(this.learnManifest), raw);
        const file = fs.realpathSync(path.isAbsolute(raw) ? raw : fs.existsSync(fromRoot) ? fromRoot : fromManifest);
        const corpus = fs.realpathSync(path.join(this.root, 'workspace/revision/corpus-learn', pre)), relative = path.relative(corpus, file);
        if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw Error('development-source-outside-corpus:' + id);
        const bytes = fs.readFileSync(file), sha256 = sha(bytes);
        if (sha256 !== p.sha256) throw Error('development-source-hash-mismatch:' + id);
        let positionsFile;
        if (p.positionsFile) {
            const raw = p.positionsFile, fromRoot = path.resolve(this.root, raw), fromManifest = path.resolve(path.dirname(this.learnManifest), raw);
            positionsFile = fs.realpathSync(path.isAbsolute(raw) ? raw : fs.existsSync(fromRoot) ? fromRoot : fs.existsSync(fromManifest) ? fromManifest : path.resolve(path.dirname(file), raw));
            if (path.dirname(positionsFile) !== path.dirname(file)) throw Error('development-positions-outside-capture:' + id);
        }
        return Object.freeze({ id, site: s.host, siteId: s.siteId, url, file, sha256, html: bytes.toString('utf8'), manifestHash, ...(positionsFile ? { positionsFile } : {}) });
    }
    records(ids, policy) { return super.records(ids, this.split === 'eval' ? 'eval' : (policy || 'dev')); }
    load(id, policy) { return super.load(id, this.split === 'eval' ? 'eval' : (policy || 'dev')); }
    // Evaluation pages without the code-tree freeze check: the frozen manifest must still match the
    // hash recorded in the freeze, and each page must match the manifest's hash.
    resolveEvaluation(id) {
        const freeze = JSON.parse(fs.readFileSync(path.join(this.root, FREEZE)));
        const manifestBytes = fs.readFileSync(path.join(this.root, freeze.manifest));
        if (sha(manifestBytes) !== freeze.files[freeze.manifest]) throw Error('evaluation-manifest-hash-mismatch');
        const manifest = JSON.parse(manifestBytes);
        if (typeof id !== 'string' || !/^eval-\d\d-p[1-5]$/.test(id)) throw Error('evaluation-page-id-required');
        const p = manifest.sites.flatMap(s => s.pages.map(page => ({ ...page, site: s.host, siteId: s.siteId }))).find(page => page.id === id);
        if (!p) throw Error('page-not-in-evaluation-manifest:' + id);
        const file = fs.realpathSync(path.resolve(this.root, p.sourceFile)), bytes = fs.readFileSync(file);
        if (sha(bytes) !== p.sha256) throw Error('evaluation-source-hash-mismatch:' + id);
        return Object.freeze({ ...p, url: p.finalUrl || p.url, file, sha256: p.sha256, html: bytes.toString('utf8'), manifestHash: sha(manifestBytes) });
    }
}

class FedLedger extends Ledger {
    constructor({ split, siteId, label, experiment, deadline = Infinity, extras = [], learning, learnManifest, ...options } = {}) {
        super(options);
        this.limits = { dollars: APPROVED.dollars, requests: APPROVED.requests, dev: APPROVED.dev };
        this.registry = new FedRegistry({ split, root: options.root, learnManifest });
        this.extras = extras.filter(id => split === 'dev' && /^dev-\d\d-c[1-9]$/.test(id) && id.startsWith(siteId + '-c'));
        if (learning !== undefined) {
            const pre = split === 'eval' ? 'eval' : split === 'dev' ? 'dev' : null;
            if (!pre || !Array.isArray(learning) || !learning.length || learning.length > 5 || new Set(learning).size !== learning.length || learning.some(id =>
                typeof id !== 'string' || !id.startsWith(siteId + '-') || !new RegExp(`^${pre}-\\d\\d-(?:p[12]|r[12]|c[1-9])$`).test(id))) throw new BoundaryError('induction-scope');
            this.learning = [...learning];
        }
        Object.assign(this, { split, siteId, label, experiment, deadline });
    }
    async run(runner, messages, metadata = {}) {
        if (Date.now() >= this.deadline) throw new BoundaryError('fed-run-deadline');
        const allowed = this.learning || [...[1, 2].map(i => this.siteId + '-p' + i), ...this.extras];
        if (!metadata.pageIds?.length || metadata.pageIds.some(id => !allowed.includes(id))) throw new BoundaryError('induction-scope');
        return super.run(runner, messages, { ...metadata, policy: this.split === 'dev' ? 'dev' : 'eval', experimentPolicy: this.label, experiment: this.experiment });
    }
}

function sites(split, ids) {
    const file = split === 'eval' ? JSON.parse(fs.readFileSync(path.join(ROOT, FREEZE))).manifest : 'workspace/revision/corpus/dev-manifest.json';
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, file)));
    return ids.map(id => { const s = manifest.sites.find(s => s.siteId === id); if (!s) throw Error('unknown-site:' + id); return s; });
}
function prompt() {
    const freeze = JSON.parse(fs.readFileSync(path.join(ROOT, FREEZE)));
    const text = fs.readFileSync(path.join(ROOT, freeze.promptFile), 'utf8');
    if (sha(text) !== freeze.promptSha256) throw Error('frozen-prompt-hash-mismatch');
    return text;
}

// A scripted runner for --dry: previews the P0-container rule once, then submits it. No network.
class DryRunner {
    constructor(record) { this.provider = 'scripted'; this.model = 'scripted'; this.turn = 0; this.record = record; }
    async generate(messages) {
        // Keep what the agent would have seen after its preview (the last message), for checking the feed.
        if (this.record && this.turn === 1) fs.writeFileSync(this.record, JSON.stringify({ systemHasCleanupGuidance: messages[0].content.includes('CLEANUP CHECK'), lastMessage: messages[messages.length - 1].content }));
        const first = JSON.parse(messages[1].content), page = first.pages[0];
        const container = page.baselines?.P0?.sourceContainers?.[0] || 'main';
        const rule = { schemaVersion: 3, name: 'dry', applicability: { hostname: first.hostname, anchors: [{ selector: container, min: 1, max: 1 }] },
            regions: [{ role: 'body', selector: container, multiple: false, required: true }], exclude: [], reveal: [],
            provenance: { model: 'scripted', inductionPages: first.inductionPages, createdAt: new Date().toISOString() } };
        this.turn++;
        return { content: JSON.stringify({ action: this.turn === 1 ? 'preview' : 'submit', rule }), usage: null };
    }
}

// Reading requests leave DryRunner's preview/submit sequence untouched.
class DryRead extends DryRunner {
    async generate(messages) {
        if (messages[0].content === RECONCILE7_PROMPT) {
            const { conflicts } = JSON.parse(messages[1].content);
            const decisions = conflicts.map(({ id, pages }) => {
                const votes = new Map();
                for (const { label } of pages) votes.set(label, (votes.get(label) || 0) + 1);
                const [label] = [...votes.keys()].sort((a, b) => votes.get(b) - votes.get(a) || Number(a === 'clutter') - Number(b === 'clutter'));
                return { id, label, reason: 'Most frequent reading, preserving the subject on ties.' };
            });
            return { content: JSON.stringify({ decisions }), usage: null };
        }
        if (![READ_PROMPT, READ2_PROMPT, READ3_PROMPT, READ6_PROMPT, READ7_PROMPT, READ8_PROMPT, READ9_PROMPT, READ11_PROMPT, READ12_PROMPT].includes(messages[0].content)) return super.generate(messages);
        const { blocks } = JSON.parse(messages[1].content), labels = {};
        const heading = blocks.find(b => b.tag === 'h1');
        for (const b of blocks) labels[b.id] = b === heading ? 'title' : b.flag ? 'clutter' : 'content';
        return { content: JSON.stringify({ labels }), usage: null };
    }
}

// Scripted judge for --dry: labels every page-1 block content, flagged ones clutter, then submits.
class DryJudge {
    constructor(record) { this.provider = 'scripted'; this.model = 'scripted'; this.turn = 0; this.record = record; }
    async generate(messages) {
        this.turn++;
        if (this.record && this.turn === 2) fs.writeFileSync(this.record, JSON.stringify({ lastMessage: messages[messages.length - 1].content }));
        if (this.turn > 1) return { content: JSON.stringify({ action: 'judge', labels: {}, submit: true }), usage: null };
        const list = JSON.parse(messages[1].content).pages[0].blockList, p1 = {};
        for (const line of list.split('\n')) { const m = line.match(/^\s*(b\d+) /); if (m) p1[m[1]] = / flag=/.test(line) ? 'clutter' : 'content'; }
        return { content: JSON.stringify({ action: 'judge', labels: { p1 }, submit: false }), usage: null };
    }
}

function layoutClass(dir, pageIds) {
    const layouts = pageIds.map(id => loadLayout(dir, id));
    return class extends LayoutViews { constructor(pages, options) { super(pages, { ...options, layouts }); } };
}

async function runSite(site, arm, { split, out, deadline, dry, systemPrompt, onEvent, layouts, maxTurns = 6, root = ROOT, learnManifest }) {
    const label = 'P4-' + arm, siteDir = path.join(out, 'sites', site.siteId);
    fs.mkdirSync(siteDir, { recursive: true });
    const trialFile = path.join(siteDir, arm + '-trial.json');
    if (fs.existsSync(trialFile)) { onEvent({ event: 'site-already-done', site: site.siteId, arm }); return; }
    const experiment = 'm16b-fed-run:' + path.basename(out);
    const recaptured = ['selfcheck6', 'selfcheck7', 'selfcheck8', 'selfcheck9', 'selfcheck10', 'selfcheck11', 'selfcheck12', 'selfcheck13', 'selfcheck14', 'reading11', 'reading12'].includes(arm);
    const multiPage = arm === 'selfcheck5' || recaptured;
    let extras = [], learning, learningError;
    if (arm === 'selfcheck5') try { extras = new FedRegistry({ split, root, learnManifest }).extras(site.siteId); }
    catch (error) { learningError = error; }
    if (recaptured) try { learning = new FedRegistry({ split, root, learnManifest }).learning(site.siteId); }
    catch (error) { learningError = error; }
    // --dry keeps its scripted requests out of the shared ledger.
    const ledger = new FedLedger({ split, siteId: site.siteId, label, experiment, deadline, root, learnManifest, extras, learning, ...(dry ? { directory: path.join(out, 'dry-ledger') } : {}) });
    const Script = arm === 'judge' ? DryJudge : ['read', 'read2', 'synth', 'synth2', 'synth3', 'cross', 'cross2', 'cross3', 'selfcheck', 'selfcheck5', 'selfcheck6', 'selfcheck7', 'selfcheck8', 'selfcheck9', 'selfcheck10', 'selfcheck11', 'selfcheck12', 'selfcheck13', 'selfcheck14', 'reading11', 'reading12'].includes(arm) ? DryRead : DryRunner;
    const makeRunner = () => dry ? new Script(path.join(siteDir, arm + '-dry-preview.json')) : new (require('../agent/runners.cjs').DeepSeekRunner)({ ledger, thinking: true });
    let runner = multiPage ? null : makeRunner();
    const started = Date.now();
    let trial;
    const pageIds = learning || [...[1, 2].map(i => site.siteId + '-p' + i), ...extras];
    try {
        if (arm === 'selfcheck5') {
            if (learningError) throw learningError;
            if (!extras.length) throw Error('no-extra-learning-pages');
            runner = makeRunner();
        }
        if (recaptured) {
            if (learningError) throw learningError;
            if (pageIds.length < (split === 'eval' ? 2 : 3)) throw Error('no-extra-learning-pages');
            runner = makeRunner();
        }
        trial = arm === 'judge'
            ? await judge().runJudgeLoop({ pageIds, runner, ledger, layouts: pageIds.map(id => loadLayout(layouts, id)), maxTurns, policy: split === 'dev' ? 'dev' : 'eval', site: site.host, onEvent, check: 'output' })
            : await runLoop({ pageIds, runner, ledger, mode: 'P4', cueLength: 60, check: 'output',
                ...(arm === 'read' ? { viewsClass: ReadViews, prepare: prepareReading, maxTurns, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + READ_GUIDANCE }
                : arm === 'synth3' ? { viewsClass: Synth3Views, prepare: prepareReading, maxTurns, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SYNTH2_GUIDANCE }
                : arm === 'cross' ? { viewsClass: CrossViews, prepare: prepareReading, maxTurns, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SYNTH2_GUIDANCE }
                : arm === 'cross2' ? { viewsClass: Cross2Views, prepare: prepareReading, maxTurns, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SYNTH2_GUIDANCE }
                : arm === 'cross3' ? { viewsClass: Cross3Views, prepare: prepareReading, maxTurns, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SYNTH2_GUIDANCE }
                : arm === 'selfcheck' ? { viewsClass: SelfCheckViews, prepare: prepareReading, maxTurns, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK_GUIDANCE }
                : arm === 'selfcheck5' ? { pageCount: pageIds.length, viewsClass: SelfCheckViews, prepare: prepareReading, maxTurns, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK5_GUIDANCE }
                : arm === 'selfcheck6' ? { pageCount: pageIds.length, viewsClass: SelfCheck6Views, prepare: prepareReading, maxTurns, selfcheck6: true, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK6_GUIDANCE }
                : arm === 'selfcheck7' ? { pageCount: pageIds.length, viewsClass: SelfCheck7Views, prepare: prepareReading, maxTurns, selfcheck6: true, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK7_GUIDANCE }
                : arm === 'selfcheck8' ? { pageCount: pageIds.length, viewsClass: SelfCheck8Views, prepare: prepareReading, maxTurns, selfcheck6: true, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK8_GUIDANCE }
                : arm === 'selfcheck9' ? { pageCount: pageIds.length, viewsClass: SelfCheck9Views, prepare: prepareReading, maxTurns, selfcheck6: true, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK9_GUIDANCE }
                : arm === 'selfcheck10' ? { pageCount: pageIds.length, viewsClass: SelfCheck10Views, prepare: prepareReading, maxTurns, selfcheck6: true, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK10_GUIDANCE }
                : arm === 'selfcheck12' ? { pageCount: pageIds.length, viewsClass: SelfCheck12Views, prepare: prepareReading, maxTurns, selfcheck6: true, selectChecked: true, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK12_GUIDANCE }
                : arm === 'selfcheck13' ? { pageCount: pageIds.length, viewsClass: SelfCheck13Views, prepare: prepareReading, maxTurns, selfcheck6: true, selectChecked: true, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK13_GUIDANCE }
                : arm === 'selfcheck14' ? { pageCount: pageIds.length, viewsClass: SelfCheck14Views, prepare: prepareReading, maxTurns, selfcheck6: true, selectChecked: true, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK14_GUIDANCE }
                // 2026-12-16 (16d H1 judgment): reading12 reads only p1/p2 (r1/r2, the pages with references) and writes no rule.
                : arm === 'reading12' ? { pageCount: pageIds.length, viewsClass: SelfCheck12Views, prepare: prepareReading, maxTurns, selfcheck6: true, retryIncomplete: true, readingOnly: ['p1', 'p2'], systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK12_GUIDANCE }
                : arm === 'reading11' ? { pageCount: pageIds.length, viewsClass: SelfCheck11Views, prepare: prepareReading, maxTurns, selfcheck6: true, retryIncomplete: true, readingOnly: ['p1', 'p2'], systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK11_GUIDANCE }
                : arm === 'selfcheck11' ? { pageCount: pageIds.length, viewsClass: SelfCheck11Views, prepare: prepareReading, maxTurns, selfcheck6: true, selectChecked: true, retryIncomplete: true, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SELFCHECK11_GUIDANCE }
                : arm === 'synth2' ? { viewsClass: Synth2Views, prepare: prepareReading, maxTurns, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SYNTH2_GUIDANCE }
                : arm === 'synth' ? { viewsClass: SynthViews, prepare: prepareReading, maxTurns, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + SYNTH_GUIDANCE }
                : arm === 'read2' ? { viewsClass: Read2Views, prepare: prepareReading, maxTurns, systemPrompt: (systemPrompt ?? SYSTEM_PROMPT) + READ2_GUIDANCE }
                    : { viewsClass: arm === 'layout' ? layoutClass(layouts, pageIds) : arm === 'fed' ? FedViews : Views, maxTurns: 6, systemPrompt }),
                policy: split === 'dev' ? 'dev' : 'eval', site: site.host, onEvent });
    } catch (error) {
        trial = { accepted: false, reason: 'runner-error:' + error.message, accounting: null };
    } finally { runner?.close?.(); }
    fs.writeFileSync(trialFile, JSON.stringify({ arm, siteId: site.siteId, accepted: trial.accepted, reason: trial.reason || null, reasons: trial.reasons || [],
        ...(multiPage ? { learningPages: pageIds } : {}),
        rule: trial.rule || null, labels: trial.labels || null, readingCheckAtSubmit: trial.readingCheckAtSubmit, selfCheckAtSubmit: trial.selfCheckAtSubmit, synthesis: trial.synthesis || null,
        compilerNotes: trial.compiled?.notes || null, endedBy: trial.endedBy || null, turns: trial.turns, accounting: trial.accounting, history: trial.history, promptHash: trial.promptHash, ms: Date.now() - started }, null, 1));
    for (const page of ['reading11', 'reading12'].includes(arm) ? [] : site.pages.slice(2)) {
        const id = page.id || page.pageId, canonical = ledger.registry.resolve(id);
        let html = '', ok = false, reason = trial.accepted ? null : (trial.reason || 'no-rule'), fallback = false;
        if (trial.accepted && trial.rule) {
            const dom = ledger.registry.load(id);
            try { const verdict = v3.useTime(dom.window.document, trial.rule, undefined, { check: 'output' }); ok = verdict.accepted; html = verdict.html || ''; reason = verdict.reasons.join(';') || null; }
            catch (error) { reason = 'use-time-error:' + error.message; }
            finally { dom.window.close(); }
        }
        if (!ok) { const b = await baseline.fromRecord('P0', canonical, { cacheDirectory: path.join(out, 'baseline-cache') }); html = b.html || ''; fallback = true; }
        fs.mkdirSync(path.join(out, 'out'), { recursive: true });
        fs.writeFileSync(path.join(out, 'out', id + '__' + label + '.html'), html);
        fs.appendFileSync(path.join(out, 'rows.jsonl'), JSON.stringify({ id, siteId: site.siteId, policy: label, ok, fallback, reason, sourceSha256: canonical.sha256 }) + '\n');
    }
    onEvent({ event: 'site-done', site: site.siteId, arm, accepted: trial.accepted, requests: trial.accounting?.requests ?? null, cost: trial.accounting?.costEstimate ?? null, ms: Date.now() - started });
}

async function main(argv) {
    const args = Object.fromEntries(argv.map(a => a.replace(/^--/, '').split('=')).map(([k, ...v]) => [k, v.length ? v.join('=') : true]));
    const split = args.split, out = path.resolve(args.out || ''), arms = String(args.arms || 'fed').split(','), concurrency = Number(args.concurrency || 1);
    if (!['dev', 'eval'].includes(split) || !args.out || !args.sites || arms.some(a => !['ctl', 'fed', 'layout', 'judge', 'read', 'read2', 'synth', 'synth2', 'synth3', 'cross', 'cross2', 'cross3', 'selfcheck', 'selfcheck5', 'selfcheck6', 'selfcheck7', 'selfcheck8', 'selfcheck9', 'selfcheck10', 'selfcheck11', 'selfcheck12', 'selfcheck13', 'selfcheck14', 'reading11', 'reading12'].includes(a)) || ((arms.includes('layout') || arms.includes('judge')) && !args.layouts)) throw Error('usage: --split=dev|eval --sites=a,b --arms=ctl,fed,layout,judge,read,read2,synth,synth2,synth3,cross,cross2,cross3,selfcheck,selfcheck5,selfcheck6,selfcheck7,selfcheck8,selfcheck9,selfcheck10,selfcheck11,selfcheck12,selfcheck13,selfcheck14,reading11,reading12 --out=DIR [--layouts=DIR]');
    const deadline = args.deadline ? Date.parse(args.deadline) : Infinity, dry = !!args.dry;
    const onEvent = e => { if (['site-done', 'site-already-done', 'request-start'].includes(e.event)) console.log(JSON.stringify({ at: new Date().toISOString(), ...e })); };
    fs.mkdirSync(out, { recursive: true });
    const base = prompt();
    const config = { startedAt: new Date().toISOString(), split, arms, sites: String(args.sites).split(','), dry, approved: APPROVED, ledgerBefore: new Ledger().totals(),
        promptSha256: { ctl: sha(base), fed: sha(base + FED_GUIDANCE), layout: sha(base + FED_GUIDANCE + LAYOUT_GUIDANCE), judge: sha(require('./judge-views.cjs').JUDGE_PROMPT),
            ...(arms.includes('read') ? { read: sha(base + READ_GUIDANCE), reading: sha(READ_PROMPT) } : {}), ...(arms.includes('synth') ? { synth: sha(base + SYNTH_GUIDANCE), reading2: sha(READ2_PROMPT) } : {}), ...(arms.some(a => ['synth2', 'synth3', 'cross', 'cross2', 'cross3'].includes(a)) ? { synth2: sha(base + SYNTH2_GUIDANCE), reading3: sha(READ3_PROMPT) } : {}),
            ...(arms.includes('selfcheck') ? { selfcheck: sha(base + SELFCHECK_GUIDANCE), reading3: sha(READ3_PROMPT) } : {}), ...(arms.includes('read2') ? { read2: sha(base + READ2_GUIDANCE), reading2: sha(READ2_PROMPT) } : {}) }, layouts: args.layouts || null, maxTurns: Number(args['max-turns'] || 6) };
    if (arms.includes('selfcheck5')) Object.assign(config.promptSha256, { selfcheck5: sha(base + SELFCHECK5_GUIDANCE), reading3: sha(READ3_PROMPT) });
    if (arms.includes('selfcheck6')) Object.assign(config.promptSha256, { selfcheck6: sha(base + SELFCHECK6_GUIDANCE), reading6: sha(READ6_PROMPT) });
    if (arms.includes('selfcheck7')) Object.assign(config.promptSha256, { selfcheck7: sha(base + SELFCHECK7_GUIDANCE), reading7: sha(READ7_PROMPT), reconcile7: sha(RECONCILE7_PROMPT) });
    if (arms.includes('selfcheck8')) Object.assign(config.promptSha256, { selfcheck8: sha(base + SELFCHECK8_GUIDANCE), reading8: sha(READ8_PROMPT) });
    if (arms.includes('selfcheck9')) Object.assign(config.promptSha256, { selfcheck9: sha(base + SELFCHECK9_GUIDANCE), reading9: sha(READ9_PROMPT) });
    if (arms.includes('selfcheck10')) Object.assign(config.promptSha256, { selfcheck10: sha(base + SELFCHECK10_GUIDANCE), reading10: sha(READ10_PROMPT) });
    if (arms.includes('selfcheck11') || arms.includes('reading11')) Object.assign(config.promptSha256, { selfcheck11: sha(base + SELFCHECK11_GUIDANCE), reading11: sha(READ11_PROMPT) });
    if (arms.includes('selfcheck12') || arms.includes('reading12')) Object.assign(config.promptSha256, { selfcheck12: sha(base + SELFCHECK12_GUIDANCE), reading12: sha(READ12_PROMPT) });
    if (arms.includes('selfcheck13')) Object.assign(config.promptSha256, { selfcheck13: sha(base + SELFCHECK13_GUIDANCE) });
    if (arms.includes('selfcheck14')) Object.assign(config.promptSha256, { selfcheck14: sha(base + SELFCHECK14_GUIDANCE) });
    fs.writeFileSync(path.join(out, 'run-' + Date.now() + '.json'), JSON.stringify(config, null, 1));
    const queue = sites(split, config.sites).flatMap(s => arms.map(arm => [s, arm]));
    let next = 0;
    const worker = async () => { while (next < queue.length) { const [s, arm] = queue[next++]; await runSite(s, arm, { split, out, deadline, dry, systemPrompt: arm === 'layout' ? base + FED_GUIDANCE + LAYOUT_GUIDANCE : arm === 'fed' ? base + FED_GUIDANCE : base, onEvent, layouts: args.layouts && path.resolve(args.layouts), maxTurns: Number(args['max-turns'] || 6) }); } };
    await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker));
    console.log(JSON.stringify({ event: 'run-done', ledgerAfter: new Ledger().totals() }));
}
if (require.main === module) main(process.argv.slice(2)).catch(error => { console.error(error.stack || error.message); process.exit(1); });
module.exports = { FedRegistry, FedLedger, APPROVED, DryRunner, DryRead, runSite, main };
