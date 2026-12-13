'use strict';
// Milestone 16b, block-judging loop (owner's choice 2026-12-13 "a"). Same request boundary,
// ledger, accounting and gate as fed-loop.cjs (copy of the frozen v6 loop), but the agent's only
// action is "judge": label blocks (content/title/price/clutter), optionally expand blocks, and
// submit. Code compiles the rule from the labels (judge-compile.cjs) after every action and shows
// it on page 2, which the agent has not labelled, so each rule is checked on a page it was not
// built from. Every message carries the full current block lists with labels and KEEP/DROP, so
// no state lives only in earlier messages.
const v3 = require('../../extension/procedure-v3.js');
const { Ledger, hash, tokens, BoundaryError } = require('../agent/ledger.cjs');
const { redact } = require('../agent/outline.cjs');
const { JudgeViews, JUDGE_PROMPT } = require('./judge-views.cjs');
const compile = options => require('./judge-compile.cjs').compile(options);

const LABELS = ['content', 'title', 'price', 'clutter'];
const PROTECTED = new Set(['content', 'title', 'price']);

function parseJudge(result) {
    const value = typeof result === 'string' ? result : result.content ?? result;
    const text = typeof value === 'string' ? value.trim().replace(/^```(?:json)?\s*|\s*```$/g, '') : value;
    const action = typeof text === 'string' ? JSON.parse(text) : text;
    if (!action || typeof action !== 'object' || Array.isArray(action) || action.action !== 'judge') throw Error('invalid-action');
    if (Object.keys(action).some(k => !['action', 'labels', 'expand', 'submit'].includes(k))) throw Error('invalid-action-fields');
    const labels = {}, expand = {};
    for (const [page, entries] of Object.entries(action.labels || {})) {
        if (!['p1', 'p2'].includes(page) || !entries || typeof entries !== 'object' || Array.isArray(entries)) throw Error('invalid-labels');
        labels[page] = {};
        for (const [id, label] of Object.entries(entries)) { if (!/^b\d+$/.test(id) || !LABELS.includes(label)) throw Error('invalid-label:' + id); labels[page][id] = label; }
    }
    for (const [page, ids] of Object.entries(action.expand || {})) {
        if (!['p1', 'p2'].includes(page) || !Array.isArray(ids) || ids.some(id => !/^b\d+$/.test(id)) || ids.length > 8) throw Error('invalid-expand');
        expand[page] = ids;
    }
    return { labels, expand, submit: action.submit === true };
}

// State: per page Map(blockId -> label). Labels on blocks that were expanded are dropped.
function statuses(views, index, labels, kept) {
    const out = new Map();
    for (const node of views.blocks(index)) {
        const id = views.blockState[index].ids.get(node), label = labels.get(id);
        const result = (kept && kept.get(node)) || '';
        const wrong = label && result && ((PROTECTED.has(label) && result !== 'KEEP') || (label === 'clutter' && result !== 'DROP'));
        out.set(node, `[${label || '-'}${result ? ' ' + result : ''}${wrong ? '!' : ''}]`);
    }
    return out;
}

async function runJudgeLoop({ pageIds, runner, ledger = runner?.ledger || new Ledger(), layouts = [], maxTurns = 6, policy = 'dev', site = null,
    systemPrompt = JUDGE_PROMPT, onEvent = () => {}, check = 'output', provenance = {}, viewsClass = JudgeViews } = {}) {
    if (!runner || typeof runner.generate !== 'function') throw Error('runner-required');
    if (!Array.isArray(pageIds) || pageIds.length !== 2) throw new BoundaryError('two-induction-page-ids-required');
    const owned = []; let records, pages, baselines;
    try {
        records = ledger.registry.records(pageIds, policy);
        for (const p of records) owned.push(ledger.registry.load(p.id, policy));
        pages = owned.map(d => d.window.document);
        baselines = await require('../agent/baselines.cjs').forPages(pageIds, { registry: ledger.registry });
    } catch (e) { owned.forEach(d => d.window.close()); throw new BoundaryError(e.message); }
    try {
        const mode = 'P4', hostname = pages[0].location.hostname, model = runner.model || 'scripted';
        const views = new viewsClass(pages, { cueLength: 60, mode, baselines, check, layouts });
        const labels = [new Map(), new Map()];
        const initial = [{ role: 'system', content: systemPrompt }, { role: 'user', content: JSON.stringify({ hostname, model, inductionPages: 2, remainingTurns: maxTurns, pages: views.initialJudge() }) }];
        const actionLog = []; let observation = { remainingTurns: maxTurns };
        const history = [], accounting = { requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, failures: 0, reportedUsageRequests: 0, costEstimate: 0 };
        let compiled = null, gate = null;
        const finish = (accepted, reason, extra = {}) => ({ accepted, reason, reasons: extra.gate?.reasons || [reason].filter(Boolean), turns: accounting.requests,
            accounting: { ...accounting, unknownUsageRequests: accounting.requests - accounting.reportedUsageRequests }, history, promptHash: hash(systemPrompt), mode,
            labels: labels.map(m => Object.fromEntries(m)), ...extra });
        const recompile = () => {
            const byElement = labels.map((m, i) => new Map([...m].map(([id, label]) => [views.blockState[i].nodes.get(id), label]).filter(([n]) => n)));
            compiled = compile({ pages, labels: byElement, hostname, model, createdAt: new Date().toISOString() });
            gate = compiled.rule ? v3.gate(pages, compiled.rule, { inventories: views.inventories, mode, baselines: views.baselines, check }) : null;
        };
        const describe = () => {
            const kept = [0, 1].map(i => compiled?.rule ? views.keptBlocks(i, compiled.rule) : { kept: null });
            return {
                rule: compiled?.rule ? { regions: compiled.rule.regions.map(r => `${r.role}: ${redact(r.selector)}`), exclude: compiled.rule.exclude.map(redact) } : null,
                compilerNotes: (compiled?.notes || []).slice(0, 20).map(redact),
                gate: gate ? { accepted: gate.accepted, reasons: gate.reasons.map(redact) } : null,
                pages: [0, 1].map(i => ({ page: i + 1, ...(kept[i].error ? { renderError: redact(kept[i].error) } : {}), outputCharacters: kept[i].outputCharacters ?? null,
                    blockList: views.listing(i + 1, statuses(views, i, labels[i], kept[i].kept)) })),
            };
        };
        for (let turn = 1; turn <= maxTurns; turn++) {
            let generated;
            try {
                const messages = [...initial, { role: 'user', content: JSON.stringify({ actionLog, ...observation, remainingTurns: maxTurns - turn + 1, lastTurn: turn === maxTurns }) }];
                onEvent({ event: 'request-start', site, mode, provider: runner.provider, turn });
                generated = await ledger.run(runner, messages, { ...provenance, policy, experimentPolicy: mode, site, pageIds, pageSourceHashes: records.map(p => p.sha256), turn });
                accounting.requests++;
            } catch (error) {
                if (!['BudgetError', 'BoundaryError'].includes(error.name)) accounting.requests++;
                accounting.costEstimate += error.costEstimate || 0;
                const failedUsage = tokens(error.usage);
                if (failedUsage) { accounting.reportedUsageRequests++; accounting.promptTokens += failedUsage.prompt; accounting.completionTokens += failedUsage.completion; accounting.cachedTokens += failedUsage.cached; }
                const outcome = error.name === 'BoundaryError' ? 'boundary' : error.name === 'BudgetError' ? 'budget' : error.code === 'output-limit' ? 'output-limit' : 'provider-error';
                accounting.failures++; history.push({ turn, outcome, reason: error.message });
                // A rule that already passed the gate is kept when a later request fails.
                if (compiled?.rule && gate?.accepted) return finish(true, null, { rule: compiled.rule, gate, compiled: { notes: compiled.notes }, endedBy: outcome });
                return finish(false, outcome, { fatal: !!error.fatal, error: error.message });
            }
            const usage = tokens(generated.usage);
            accounting.costEstimate += generated.costEstimate || 0;
            if (usage) { accounting.reportedUsageRequests++; accounting.promptTokens += usage.prompt; accounting.completionTokens += usage.completion; accounting.cachedTokens += usage.cached; }
            let action;
            try { action = parseJudge(generated); }
            catch (error) {
                accounting.failures++; ledger.outcome(generated.ledgerId, 'invalid', [error.message]);
                history.push({ turn, outcome: 'invalid', reason: error.message });
                actionLog.push(JSON.stringify({ turn, action: 'invalid', error: error.message }));
                observation = { error: 'invalid-action: ' + error.message + '. Return one judge action as JSON.', ...(compiled ? describe() : {}) };
                if (turn === maxTurns) break;
                continue;
            }
            const unknown = [], expanded = [];
            for (const [page, ids] of Object.entries(action.expand)) {
                const index = page === 'p1' ? 0 : 1;
                for (const id of ids) {
                    try { const r = views.expand(index + 1, id); expanded.push(r); if (r.expanded) labels[index].delete(id); }
                    catch { unknown.push(page + ':' + id); }
                }
            }
            for (const [page, entries] of Object.entries(action.labels)) {
                const index = page === 'p1' ? 0 : 1, state = views.blockState[index];
                for (const [id, label] of Object.entries(entries)) {
                    const node = state.nodes.get(id);
                    if (!node || !state.list.includes(node)) { unknown.push(page + ':' + id); continue; }
                    labels[index].set(id, label);
                }
            }
            recompile();
            const submit = action.submit || turn === maxTurns;
            const outcome = !compiled.rule ? 'no-rule' : gate.accepted ? 'accepted' : 'rejected';
            ledger.outcome(generated.ledgerId, outcome, gate ? gate.reasons : (compiled.notes || []).slice(0, 5));
            history.push({ turn, action: 'judge', submit, outcome, labelled: labels.map(m => m.size), expanded: expanded.filter(e => e.expanded).length, unknown: unknown.length,
                reasons: gate ? gate.reasons : [], notes: (compiled.notes || []).slice(0, 5) });
            actionLog.push(JSON.stringify({ turn, labelled: labels.map(m => m.size), expanded: expanded.map(e => `${e.block}${e.expanded ? '->' + e.into.join(',') : ':no-parts'}`), submit, outcome }));
            onEvent({ event: 'action-result', site, mode, provider: runner.provider, turn, action: 'judge', outcome });
            if (submit && compiled.rule && gate.accepted) return finish(true, null, { rule: compiled.rule, gate, compiled: { notes: compiled.notes } });
            if (turn === maxTurns) return finish(false, compiled.rule ? 'gate-rejected' : 'no-rule', { rule: compiled.rule, gate, compiled: { notes: compiled.notes } });
            observation = { ...(submit ? { submitRejected: true } : {}), ...(unknown.length ? { unknownBlocks: unknown.slice(0, 20) } : {}), ...describe() };
        }
        // The last turn submits automatically: a rule that passed the gate stands even when the last reply was unusable.
        if (compiled?.rule && gate?.accepted) return finish(true, null, { rule: compiled.rule, gate, compiled: { notes: compiled.notes }, endedBy: 'auto-submit' });
        return finish(false, compiled?.rule ? 'gate-rejected' : 'missing-final-rule', compiled?.rule ? { rule: compiled.rule, gate } : {});
    } finally { owned.forEach(d => d.window.close()); }
}

module.exports = { runJudgeLoop, parseJudge, JUDGE_PROMPT, LABELS };
