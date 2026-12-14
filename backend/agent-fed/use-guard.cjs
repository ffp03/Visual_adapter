'use strict';
// 2026-12-14, 16d: use-time exclude guard (run-time execution check in the spirit of AutoCrawler's
// execute-and-verify). An exclude learnt on the two example pages should remove about as much
// substantial prose on a new page as it did there. dev-09: an add-ons panel excluded on p1/p2 wraps
// the specifications on p3/p5. footprint() records, per exclude, the most substantive non-sidebar
// characters (v3 blocks, link density < 0.3) it removed on the induction pages; guard() drops, on
// one page, every exclude that removes more than max(FACTOR x footprint, FLOOR) such characters.
const v3 = require('../../extension/procedure-v3.js');
const FACTOR = 3, FLOOR = 300;
function removedProse(doc, selector, list) {
    let removed;
    try { removed = v3.matches(doc, selector); } catch { return 0; }
    if (!removed.length) return 0;
    return list.filter(b => removed.some(n => n.contains(b.node))).reduce((sum, b) => sum + b.characters, 0);
}
const prose = doc => v3.blocks(doc, { excludeClutter: true }).filter(b => !b.sidebar && b.linkDensity < 0.3);
function footprint(docs, rule) {
    const lists = docs.map(prose), out = {};
    for (const selector of rule.exclude || []) out[selector] = Math.max(0, ...docs.map((d, i) => removedProse(d, selector, lists[i])));
    return out;
}
function guard(doc, rule, prints) {
    const list = prose(doc), dropped = [];
    const exclude = (rule.exclude || []).filter(selector => {
        const now = removedProse(doc, selector, list), limit = Math.max(FACTOR * (prints[selector] || 0), FLOOR);
        if (now > limit) { dropped.push({ selector, removed: now, limit }); return false; }
        return true;
    });
    return { rule: { ...rule, exclude }, dropped };
}
module.exports = { footprint, guard, FACTOR, FLOOR };
