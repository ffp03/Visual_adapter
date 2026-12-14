'use strict';
// 2026-12-14 (16d): reapply saved trial rules to held-out pages p3-p5 with the use-time exclude
// guard, no model calls. Writes a cleanup-ablate data folder.
//   node guard-reapply.cjs <data dir> <label> <trial.json>...
const fs = require('fs'), path = require('path'), { JSDOM, VirtualConsole } = require('jsdom'), parse5 = require('parse5');
const v3 = require('../../extension/procedure-v3.js'), { footprint, guard } = require('./use-guard.cjs');
const [data, label, ...trials] = process.argv.slice(2);
const corpus = 'workspace/revision/corpus/dev';
fs.mkdirSync(path.join(data, 'out'), { recursive: true }); fs.mkdirSync(path.join(data, 'ref'), { recursive: true });
const rows = ['id,siteId,policy'], log = [];
const load = id => { const site = id.replace(/-p\d$/, ''), dir = path.join(corpus, site, id), ref = JSON.parse(fs.readFileSync(path.join(dir, 'reference.json')));
    // As PageRegistry.load: style elements removed with parse5 before jsdom parses the page.
    const tree = parse5.parse(fs.readFileSync(path.join(dir, 'rendered-dom.html'), 'utf8'));
    const strip = n => { if (n.childNodes) { n.childNodes = n.childNodes.filter(c => c.tagName !== 'style'); n.childNodes.forEach(strip); } if (n.content) strip(n.content); };
    strip(tree);
    return { dom: new JSDOM(parse5.serialize(tree), { url: ref.url, virtualConsole: new VirtualConsole() }), dir }; };
for (const file of trials) {
    const t = JSON.parse(fs.readFileSync(file)), site = t.siteId, origOut = path.join(path.dirname(path.dirname(path.dirname(file))), 'out');
    let prints = null;
    if (t.accepted && t.rule) { const seeds = [1, 2].map(i => load(`${site}-p${i}`)); prints = footprint(seeds.map(s => s.dom.window.document), t.rule); seeds.forEach(s => s.dom.window.close()); }
    for (const i of [3, 4, 5]) {
        const id = `${site}-p${i}`, policy = 'P4-' + label, { dom, dir } = load(id);
        let html = null, dropped = [];
        if (prints) {
            const g = guard(dom.window.document, t.rule, prints); dropped = g.dropped;
            if (dropped.length) { try { const v = v3.useTime(dom.window.document, g.rule, undefined, { check: 'output' }); if (v.accepted) html = v.html; } catch {} }
        }
        dom.window.close();
        if (html === null) html = fs.readFileSync(path.join(origOut, `${id}__P4-${t.arm}.html`), 'utf8');
        fs.writeFileSync(path.join(data, 'out', `${id}__${policy}.html`), html);
        fs.copyFileSync(path.join(dir, 'reference.json'), path.join(data, 'ref', id + '.json'));
        rows.push(`${id},${site},${policy}`); log.push({ id, arm: t.arm, prints, dropped });
    }
}
fs.writeFileSync(path.join(data, 'scores-v6.csv'), rows.join('\n') + '\n');
fs.writeFileSync(path.join(data, 'guard-log.json'), JSON.stringify(log, null, 1));
console.log(rows.length - 1, 'rows;', log.filter(l => l.dropped.length).map(l => l.id + ':' + l.dropped.map(d => d.selector).join('|')).join(' '));
