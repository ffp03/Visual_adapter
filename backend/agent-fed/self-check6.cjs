'use strict';
// 2026-12-16 (16d debugging, owner): repeated small widgets were buried in prose,
// cut differently across captures, and crowded out of feedback. Keep this arm separate.
const fs = require('fs');
const v3 = require('../../extension/procedure-v3.js');
const { redact } = require('../agent/outline.cjs');
const { MAX_BLOCKS } = require('./judge-views.cjs');
const { weak, READ3_PROMPT } = require('./read-views.cjs');
const { SelfCheckViews, SELFCHECK5_GUIDANCE } = require('./self-check.cjs');
const DETAILS = 'Grouped widget blocks use count and sel for all instances (inside lists containing blocks); pos gives column, vertical page percent, pixel w x h and hidden state.';
const READ6_PROMPT = READ3_PROMPT + '\n' + DETAILS;
const SELFCHECK6_GUIDANCE = SELFCHECK5_GUIDANCE + '\n' + DETAILS +
    ' reading-conflict means readings disagree on a selector: decide its site-wide role. dropped-exclude means an exclude from your last checked rule, which removed only clutter, is missing now; rules replace, so list every exclude you keep. An unpreviewed submit comes back once with selfCheck and gate feedback, even on the last turn; at most one extra must-submit request is granted (7 writer requests total), and the following submit is used as is.';
const token = s => /^(?:[A-Za-z_]|-[A-Za-z_-])[\w-]*$/.test(s) && !/\d/.test(s);
const norm = s => v3.norm(String(s).replace(/[\u200B-\u200D\u2060\uFEFF]/g, ''));

// Align the browser's querySelectorAll order, not jsdom's noscript descendants.
// Bounded tag lookahead tolerates stripped style nodes without quadratic alignment.
function positions(doc, source) {
    try {
        const data = typeof source === 'string' ? JSON.parse(fs.readFileSync(source, 'utf8')) : source;
        if (!data || !Array.isArray(data.rows) || !Array.isArray(data.columns) || !(data.page?.height > 0)) return null;
        const columns = new Map(data.columns.map((name, i) => [name, i]));
        if (!['tag', 'x', 'y', 'width', 'height'].every(k => columns.has(k))) return null;
        const elements = [...doc.documentElement.querySelectorAll('*')].filter(n => !n.parentElement?.closest('noscript'));
        // The page loader strips <style> (backend/agent/pages.cjs) and jsdom keeps SVG tag names lower case.
        const tag = r => String(r?.[columns.get('tag')] || '').toUpperCase(), name = n => n?.tagName?.toUpperCase();
        const rows = data.rows.filter(r => tag(r) !== 'STYLE'), result = new Map();
        let i = 0, j = 0;
        while (i < elements.length && j < rows.length) {
            if (name(elements[i]) !== tag(rows[j])) {
                let a = 1, b = 1;
                while (a <= 16 && name(elements[i + a]) !== tag(rows[j])) a++;
                while (b <= 16 && tag(rows[j + b]) !== name(elements[i])) b++;
                if (a > 16 && b > 16) { i++; j++; }
                else if (a < b) i += a; else j += b;
                continue;
            }
            result.set(elements[i++], rows[j++]);
        }
        if (result.size / Math.max(elements.length, rows.length, 1) < 0.98) return null;
        const get = (row, k) => row[columns.get(k)];
        const format = node => {
            const row = result.get(node);
            if (!row) return undefined;
            const [x, y, w, h] = ['x', 'y', 'width', 'height'].map(k => Number(get(row, k)));
            if (![x, y, w, h].every(Number.isFinite)) return undefined;
            const width = data.viewport?.width || 1280;
            const col = w >= 0.7 * width ? 'full' : x + w <= 0.35 * width ? 'left' : x >= 0.65 * width ? 'right' : 'main';
            const hidden = w <= 0 || h <= 0 || ['displayNone', 'visibilityHidden', 'opacityZero', 'ariaHidden'].some(k => get(row, k) === true || get(row, k) === 1);
            // Lazy pages grow after capture (DFRobot y reached 20x page.height): give pixels then.
            const at = y <= data.page.height ? `${Math.round(100 * y / data.page.height)}%` : `${Math.round(y)}px`;
            return `${col} ${at} ${Math.round(w)}x${Math.round(h)}${hidden ? ' hidden' : ''}`;
        };
        return { format, aligned: result.size };
    } catch { return null; } // Optional capture evidence must never break a reading.
}

class SelfCheck6Views extends SelfCheckViews {
    get proportionalPresence() { return false; }
    get readPrompt() { return READ6_PROMPT; }
    constructor(pages, options = {}) {
        super(pages, options);
        this.pageNames = pages.map((_, i) => {
            const name = options.pageIds?.[i]?.split('-').at(-1);
            return /^r[12]$/.test(name) ? 'p' + name.slice(1) : name || (i < 2 ? 'p' + (i + 1) : 'c' + (i - 1));
        });
        this.names = new Map();
        this.signatures = new Map();
        this.groups = pages.map(() => new Map());
        // 2026-12-16 (offline block check): measuring every node cached its full text (Pi Hut ran out of
        // memory at 7 GB) and grouped inline links, headings and menu titles. Count characters in one
        // pass, and group only block-level widgets with mostly identical text (digits ignored).
        const INLINE = /^(A|SPAN|BDI|BDO|CODE|EM|STRONG|B|I|U|S|ABBR|SUP|SUB|SMALL|LABEL|TIME|DFN|CITE|Q|MARK|KBD|VAR|SAMP|IMG|BR|WBR|SVG|PATH|USE|G|BUTTON|INPUT|SELECT|TEXTAREA|OPTION|H1|H2|H3|H4|H5|H6|TD|TH|TR|DT|DD)$/;
        const big = new Set(), perPage = new Map();
        const signatures = pages.map((doc, i) => {
            const map = this.maps[i], roots = new Set(this.blocks(i)), bySel = new Map(), size = new Map();
            const count = node => {
                let n = 0;
                for (const c of node.childNodes) {
                    if (c.nodeType === 3) n += c.nodeValue.replace(/\s+/g, '').length;
                    else if (c.nodeType === 1 && !/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/i.test(c.tagName)) n += count(c);
                }
                size.set(node, n); return n;
            };
            count(doc.body);
            const visit = (node, host) => {
                if (!map.allowed.has(node)) return;
                if (roots.has(node)) host = node;
                const sel = host && (!INLINE.test(node.tagName.toUpperCase()) || this.groupControl?.(node)) ? this.signature(node) : undefined;
                if (sel) {
                    const characters = size.get(node) || 0;
                    if (characters > 200) big.add(sel);
                    else {
                        if (!bySel.has(sel)) bySel.set(sel, []);
                        bySel.get(sel).push({ node, host, characters, key: characters ? norm(node.textContent).replace(/\d+/g, '#').toLowerCase() : '' });
                    }
                }
                for (const child of node.children) visit(child, host);
            };
            visit(doc.body, null);
            for (const [sel, items] of bySel) perPage.set(sel, Math.max(perPage.get(sel) || 0, items.length));
            return bySel;
        });
        const recurrence = new Map(), keys = new Map();
        for (const page of signatures) for (const [sel, items] of page) {
            recurrence.set(sel, (recurrence.get(sel) || 0) + 1);
            if (!keys.has(sel)) keys.set(sel, new Map());
            for (const x of items) keys.get(sel).set(x.key, (keys.get(sel).get(x.key) || 0) + 1);
        }
        const boilerplate = sel => {
            const k = [...keys.get(sel)].sort((a, b) => b[1] - a[1])[0], total = [...keys.get(sel).values()].reduce((a, b) => a + b, 0);
            return k && k[0].length >= 8 && k[1] / total >= 0.5;
        };
        const fractionOk = (items, i) => {
            const inner = items.filter(x => x.node !== x.host), hosts = new Set(inner.map(x => x.host));
            return inner.reduce((sum, x) => sum + x.characters, 0) <=
                0.5 * [...hosts].reduce((sum, n) => sum + this.maps[i].measure(n).characters, 0);
        };
        const eligible = new Set();
        signatures.forEach((page, i) => { for (const [sel, items] of page) if (recurrence.get(sel) >= 2 && !big.has(sel) && perPage.get(sel) <= 40 &&
            items.some(x => x.node !== x.host && x.characters > 0) && boilerplate(sel) && fractionOk(items, i)) eligible.add(sel); });
        const original = this.blockLists;
        this.blockLists = pages.map((doc, i) => {
            const map = this.maps[i], state = this.blockState[i], layout = positions(doc, options.positions?.[i]);
            state.groups = this.groups[i];
            const record = (node, extra = {}) => ({ id: this.blockId(i, node), tag: node.tagName.toLowerCase(),
                characters: map.measure(node).characters, cue: this.redactCue(map.measure(node).text).slice(0, 80),
                ...(this.readingSelector(node) ? { sel: this.readingSelector(node) } : {}),
                ...(layout?.format(node) ? { pos: layout.format(node) } : {}), flag: this.flagFor(i, node) || undefined, ...extra });
            const base = original[i].map(b => record(state.nodes.get(b.id), b.inside ? { inside: [b.inside] } : {})), nested = [];
            // Read2's extra semantic parts used a separate budget. This reading has one cap.
            while (base.length > MAX_BLOCKS) {
                const smallest = base.filter(b => b.inside).sort((a, b) => a.characters - b.characters)[0];
                if (!smallest) break;
                base.splice(base.indexOf(smallest), 1);
            }
            for (const [sel, items] of signatures[i]) {
                if (!eligible.has(sel) || items.some(x => x.characters > 200) || !fractionOk(items, i)) continue;
                const total = items.reduce((sum, x) => sum + map.measure(x.node).characters, 0), hosts = new Set(items.map(x => x.host));
                if (!total) continue;
                // If the partition already cut a widget out on another capture, merge those
                // roots into the same group too; merging roots removes no surrounding prose.
                // A recursive signature would count its own text twice; leave it in the partition.
                const nodes = new Set(items.map(x => x.node));
                if (items.some(x => { for (let p = x.node.parentElement; p; p = p.parentElement) if (nodes.has(p)) return true; return false; })) continue;
                const block = record(items[0].node, { sel, count: items.length, characters: total,
                    inside: [...hosts].filter(n => !nodes.has(n)).map(n => this.blockId(i, n)) });
                nested.push({ block, nodes: [...nodes] });
            }
            // 90 blocks remains a hard reading budget; prefer widgets with more evidence.
            // Keep the outermost of nested widget groups (Pi Hut: 4-6 wrappers of one vote widget).
            const grouped = new Map(nested.flatMap(g => g.nodes.map(n => [n, g])));
            const inner = g => g.nodes.every(n => { for (let p = n.parentElement; p; p = p.parentElement) { const o = grouped.get(p); if (o && o !== g) return true; } return false; });
            for (const g of nested.filter(inner)) nested.splice(nested.indexOf(g), 1);
            nested.sort((a, b) => b.block.characters - a.block.characters || a.block.sel.localeCompare(b.block.sel));
            const chosen = [...nested], baseNodes = new Set(base.map(b => state.nodes.get(b.id)));
            const cost = g => 1 - g.nodes.reduce((sum, n) => sum + Number(baseNodes.has(n)), 0);
            // Each node has one signature. Track the block count without rescanning all
            // instances on every dropped group (large captures can have thousands of names).
            let count = base.length + chosen.reduce((sum, g) => sum + cost(g), 0);
            while (chosen.length && count > MAX_BLOCKS) count -= cost(chosen.pop());
            const owners = new Map(chosen.flatMap(g => g.nodes.map(n => [n, g.block.id])));
            for (const g of chosen) this.groups[i].set(g.block.id, g.nodes);
            const out = [...base.filter(b => !owners.has(state.nodes.get(b.id))), ...chosen.map(g => g.block)];
            for (const b of out) if (b.inside) b.inside = [...new Set(b.inside.map(id => owners.get(state.nodes.get(id)) || id))].filter(id => id !== b.id);
            this.extendReading?.(i, out, layout);
            return out;
        });
    }
    signature(node) {
        if (this.signatures.has(node)) return this.signatures.get(node);
        const tag = node.tagName.toLowerCase();
        const classes = [...node.classList].filter(c => token(c) && !weak(tag + '.' + c)).sort();
        let sel = classes.length ? tag + classes.map(c => '.' + c).join('') : token(node.id) ? tag + '#' + node.id : undefined;
        if (sel && (sel.length > 300 || redact(sel) !== sel)) sel = undefined;
        this.signatures.set(node, sel);
        return sel;
    }
    readingSelector(node) {
        if (this.names.has(node)) return this.names.get(node);
        const sel = this.signature(node) || this.selectorHints(node).find(s => !/\d/.test(s) && !weak(s));
        this.names.set(node, sel);
        return sel;
    }
    nodesFor(i, id) { return this.groups[i].get(id) || [this.blockState[i].nodes.get(id)]; }
    setLabels(i, labels) { const skipped = super.setLabels(i, labels); this.textCache = []; return skipped; }
    readingConflicts() {
        const bySel = new Map();
        this.blockLists.forEach((blocks, i) => blocks.forEach(b => {
            const label = this.labels[i][b.id]?.label;
            if (!b.sel || !label) return;
            if (!bySel.has(b.sel)) bySel.set(b.sel, {});
            bySel.get(b.sel)[this.pageName(i)] = label;
        }));
        return [...bySel].filter(([, labels]) => Object.values(labels).includes('clutter') && Object.values(labels).some(l => l !== 'clutter'))
            .map(([sel, labels]) => ({ kind: 'reading-conflict', severity: 'check', sel, labels,
                advice: 'Decide whether this is content or clutter on this site; the rule treats it the same on every page.' }));
    }
    labelledNodes(i) {
        const conflicts = new Set(this.readingConflicts().map(f => f.sel)), out = new Map();
        for (const b of this.blockLists[i]) {
            const entry = this.labels[i][b.id];
            if (entry) for (const node of this.nodesFor(i, b.id)) out.set(node, { ...entry, block: b.id,
                ...(conflicts.has(b.sel) ? { label: 'conflict' } : {}) });
        }
        return out;
    }
    // One text walk assigns ownership to the innermost label, including every group instance.
    // Normalization at the owner boundary prevents whitespace or nested groups double counting.
    ownedText(i) {
        this.textCache = this.textCache || [];
        if (this.textCache[i]) return this.textCache[i];
        const labels = this.labelledNodes(i), pieces = new Map([...labels.keys()].map(n => [n, []])), map = this.maps[i];
        const unlabelled = this.excludeVerdict ? [] : null;
        const boundaries = unlabelled && new Set(this.blockLists[i].flatMap(b => this.nodesFor(i, b.id)));
        const visit = (node, host) => {
            if (!map.allowed.has(node) || (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(node.tagName) && !this.disclosureButton?.(node))) return;
            if (labels.has(node)) host = node;
            else if (boundaries?.has(node)) host = null;
            for (const child of node.childNodes) {
                if (child.nodeType === 1) visit(child, host);
                else if (child.nodeType === 3 && host) pieces.get(host).push({ parent: node, text: child.nodeValue });
                else if (child.nodeType === 3 && unlabelled) unlabelled.push({ parent: node, text: child.nodeValue });
            }
        };
        visit(this.pages[i].body, null);
        return (this.textCache[i] = { labels, pieces, ...(unlabelled ? { unlabelled } : {}) });
    }
    readingCheck(i, rule, rendered) {
        let output;
        try { output = norm(rendered === undefined ? this.renderedText(v3.render(this.pages[i], rule)) : rendered); }
        catch { return { error: 'render-failed' }; }
        const all = selectors => selectors.flatMap(s => { try { return v3.matches(this.pages[i], s); } catch { return []; } });
        const regions = new Set(all((rule.regions || []).map(r => r.selector))), excludes = new Set(all(rule.exclude || []));
        const visible = new Map();
        const retained = node => {
            if (visible.has(node)) return visible.get(node);
            let within = false;
            for (let up = node; up; up = up.parentElement) { if (excludes.has(up)) return false; if (regions.has(up)) within = true; }
            visible.set(node, within); return within;
        };
        const { labels, pieces } = this.ownedText(i), entries = new Map();
        const summary = { contentCharacters: 0, contentKeptShare: null, clutterCharactersInOutput: 0, titleKept: null, priceKept: null };
        let contentKept = 0;
        for (const [node, parts] of pieces) {
            const { label, block, cue } = labels.get(node);
            const characters = norm(parts.map(p => p.text).join('')).length;
            if (!characters || label === 'conflict') continue;
            let total = 0, found = 0;
            const offsets = new Map();
            for (const p of parts) {
                const text = norm(p.text); if (!text) continue;
                total += text.length;
                const at = output.indexOf(text, offsets.get(text) || 0);
                if (retained(p.parent) && at >= 0) { found += text.length; offsets.set(text, at + text.length); }
            }
            const present = total > 0 && found / total >= 0.6;
            // 2026-12-19 (owner: reduce hard-coding): proportionalPresence credits the share actually kept
            // instead of the fixed 60% whole-block threshold. Off by default.
            const share = this.proportionalPresence ? (total > 0 ? found / total : 0) : Number(present);
            if (label === 'content') { summary.contentCharacters += characters; contentKept += characters * share; }
            else if (label === 'clutter') { summary.clutterCharactersInOutput += Math.round(characters * share); }
            else summary[label + 'Kept'] = summary[label + 'Kept'] !== false && present;
            if ((label === 'clutter') !== present) continue;
            if (!entries.has(block)) entries.set(block, { block, label, characters: 0, cue, instances: 0 });
            const e = entries.get(block); e.characters += characters; e.instances++;
        }
        if (summary.contentCharacters) summary.contentKeptShare = contentKept / summary.contentCharacters;
        const describe = e => ({ ...e, sel: this.blockLists[i].find(b => b.id === e.block)?.sel,
            selectors: this.blockLists[i].find(b => b.id === e.block)?.sel ? [this.blockLists[i].find(b => b.id === e.block).sel] : [] });
        return { summary, missing: [...entries.values()].filter(e => e.label !== 'clutter').map(describe),
            surplus: [...entries.values()].filter(e => e.label === 'clutter').map(describe) };
    }
    blockAround(i, node) {
        const labels = this.labelledNodes(i);
        for (let up = node.parentElement; up; up = up.parentElement) if (labels.has(up)) return { ...labels.get(up), node: up };
        return null;
    }
    covered(i, selector, label) {
        let found;
        try { found = v3.matches(this.pages[i], selector); } catch { return []; }
        const { labels, pieces } = this.ownedText(i), out = [];
        for (const [node, entry] of labels) if ((!label || entry.label === label) && found.some(m => m.contains(node)))
            out.push({ ...entry, node, characters: norm(pieces.get(node).map(p => p.text).join('')).length });
        return out;
    }
    clutterOnly(selector) {
        let characters = 0;
        for (const i of this.pages.keys()) {
            let found;
            try { found = v3.matches(this.pages[i], selector); } catch { return false; }
            const { labels, pieces } = this.ownedText(i), matched = new Set(found);
            const within = node => { for (let up = node; up; up = up.parentElement) if (matched.has(up)) return true; return false; };
            for (const [node, parts] of pieces) for (const p of parts) if (within(p.parent)) {
                const n = norm(p.text).length;
                if (n && labels.get(node).label !== 'clutter') return false;
                characters += n;
            }
            for (const m of found) if (!labels.has(m) && this.blockAround(i, m)?.label !== 'clutter' && !this.covered(i, selector).length) return false;
        }
        return characters > 0;
    }
    groupFindings(findings, conflicts) {
        const groups = new Map(), out = [], bad = new Set(conflicts.map(f => f.sel));
        for (const f of findings) {
            if (f.kind === 'exclude-removes-content' && bad.has(f.selector)) continue;
            if (f.kind !== 'clutter-kept') { out.push(f); continue; }
            const i = this.pages.findIndex((_, i) => this.pageLabel(i) === f.page), block = this.blockLists[i].find(b => b.id === f.block);
            const sel = block?.sel;
            if (bad.has(sel)) continue;
            const key = sel || norm(f.cue).replace(/\d+/g, '').toLowerCase();
            if (!groups.has(key)) groups.set(key, { kind: f.kind, severity: f.severity, ...(sel ? { sel } : {}), pages: [], instances: 0,
                characters: 0, cue: f.cue, safeExcludes: [], advice: f.advice });
            const g = groups.get(key);
            if (!g.pages.includes(f.page)) g.pages.push(f.page);
            g.instances += f.instances || block?.count || 1; g.characters += f.characters;
            if (f.severity === 'fix') g.severity = 'fix';
            for (const s of f.safeExcludes) if (!g.safeExcludes.some(h => h.selector === s.selector)) g.safeExcludes.push(s);
        }
        return [...out, ...groups.values(), ...conflicts];
    }
    // The loop owns the single unpreviewed-submit round; no hidden repair or extra refusal.
    reviewSubmit() { return null; }
    // 2026-12-16 (16d debugging, Purdue OWL/W3C/RFC/DFRobot): the agent replaced its exclude list
    // instead of adding to it and lost a correct exclude. Report excludes dropped since the last
    // checked rule that removed only reading clutter.
    preview(rule) {
        const result = super.preview(rule);
        const now = new Set(Array.isArray(rule?.exclude) ? rule.exclude.filter(s => typeof s === 'string') : []);
        const shortened = this.shortestSelector && new Set([...now].map(s => this.shortestSelector(s)));
        const dropped = [];
        for (const selector of this.lastExcludes || []) {
            if (now.has(selector) || shortened?.has(this.shortestSelector(selector))) continue;
            if (this.droppedFinding) {
                const finding = this.droppedFinding(selector);
                if (finding) dropped.push(finding);
                continue;
            }
            let clutter = 0, content = 0;
            const pages = [];
            for (const i of this.pages.keys()) {
                const hits = this.covered(i, selector);
                const c = hits.filter(h => h.label === 'clutter').reduce((n, h) => n + h.characters, 0);
                const k = hits.filter(h => h.label === 'content' || h.label === 'title' || h.label === 'price').reduce((n, h) => n + h.characters, 0);
                clutter += c; content += k;
                if (c) pages.push(this.pageLabel(i));
            }
            if (clutter > 0 && content === 0 && (!this.droppedOnlyClutter || this.droppedOnlyClutter(selector))) dropped.push({ kind: 'dropped-exclude', severity: 'fix', page: null, selector: redact(selector),
                characters: clutter, pages, advice: 'Your last checked rule had this exclude and it removed only clutter. Keep it unless you meant to drop it.' });
        }
        this.lastExcludes = [...now];
        if (dropped.length && result.selfCheck && !result.selfCheck.error) {
            const sc = result.selfCheck;
            sc.findings = [...dropped, ...(sc.findings || [])];
            sc.counts = { ...(sc.counts || {}), 'dropped-exclude': dropped.length };
            sc.fix = (sc.fix || 0) + dropped.length;
            this.resolveAdvice?.(sc);
        }
        return result;
    }
}

module.exports = { SelfCheck6Views, READ6_PROMPT, SELFCHECK6_GUIDANCE, positions };
