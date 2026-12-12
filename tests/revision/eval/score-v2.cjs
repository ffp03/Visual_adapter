'use strict';
// Scorer v2 (2026-12-12, milestone 15). Written beside the frozen score.cjs, which stays unchanged.
// Changes come from judging 15 held-out pages by eye (workspace/revision/analysis/2026-12-12-judge/judgements.md):
//  1. Content precedence: output tokens assigned to a content unit never count as clutter (NumPy: the sidebar
//     clutter unit repeats the topic list, so v1 counted the content as clutter).
//  2. Clutter = every stretch of >= runTokens consecutive words copied from a clutter passage, every copy of it,
//     plus every exact copy of a short clutter unit; v1 counted the union of scattered LCS matches of every
//     clutter unit, present or not, and each passage once (NPS too harsh, BBC consent placeholders too lenient).
//  3. Heading anchor glyphs (pilcrow, zero-width characters, a lone "#") are removed and curly quotes folded to
//     straight ones (Readability's OCaml title), in reference and output alike, before matching (Django, Vue: the title was "missing" because of the glyph).
//  4. Reference units with identical text count once, for recall, order and protection (a title wins the group),
//     so a reference that lists the same text twice no longer forces order tau to 0 (Pimoroni).
//  5. Output text repeated (>= dupTokens consecutive words) counts as clutter for every copy but the one holding the
//     content, also when the reference lists the text twice (Logitech carousel slides).
//  6. A present required unit the one-copy-each order assignment cannot place keeps the position of its own best
//     match instead of forcing order tau to 0 (Readability on ScienceDaily and OCaml).
//  7. Page-type essentials by role: every price unit present (product pages); item recall >= completeThreshold
//     (listing pages).
// Clutter share = clutter characters / characters of classified text (content + clutter); unlabelled text is
// reported as unclassifiedShare (Codex review 2026-12-12). Verdict bands: clean (clutter <= cleanClutter) and
// acceptable (clutter <= acceptableClutter); both need content, title, price, items and order. Matching thresholds are those of v1.
const V1 = require('./score.cjs');
const { normalize, tokenize, matchUnit, alignContent, kendallTau, characterLength, htmlText } = V1;
const SCORING_VERSION = '2026-12-12-v2-content-precedence-every-copy';
const DEFAULTS = Object.freeze({ ...V1.DEFAULTS, cleanClutter: 0.05, acceptableClutter: 0.15, runTokens: 5, dupTokens: 8 });

const clean = value => normalize(normalize(value)
  .replace(/[\u200B-\u200D\u2060\uFEFF]/gu, '')
  .replace(/\u00B6/gu, ' ')
  .replace(/[\u2018\u2019\u201A\u201B\u2032]/gu, "'").replace(/[\u201C\u201D\u201E\u201F\u2033]/gu, '"')
  .replace(/(^|\s)#(?=\s|$)/gu, ' '));
// Clutter matching ignores case and surrounding punctuation ("Share:" = "share").
const key = value => { const k = value.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''); return k || value; };

function score(output, reference, options = {}) {
  const opts = Object.fromEntries(Object.entries(DEFAULTS).map(([k, v]) => [k, options[k] ?? v]));
  if (!reference || !Array.isArray(reference.content) || !Array.isArray(reference.noise)) throw Error('invalid-reference');
  if (reference.content.some(u => !u || typeof u.required !== 'boolean')) throw Error('invalid-reference-required');
  if ([...reference.content, ...reference.noise].some(u => typeof u.text !== 'string' || !normalize(u.text))) throw Error('empty-reference-unit');
  const text = clean(options.format === 'html' ? htmlText(output) : output), tokens = tokenize(text);
  const keys = tokens.map(t => key(t.value));
  const all = reference.content.map((u, index) => ({ index, id: u.id ?? 'c' + index, role: u.role, required: u.required, text: clean(u.text) }));
  const emptiedRequiredUnits = all.filter(u => !u.text && u.required).map(u => u.id);
  // 4. Units with identical text form one group, counted once for recall, order and protection. The group's
  //    canonical unit is its first title unit, else its first unit; the group is required if any member is.
  const groups = new Map();
  for (const u of all.filter(u => u.text)) { if (!groups.has(u.text)) groups.set(u.text, []); groups.get(u.text).push(u); }
  const units = [...groups.values()].map(g => ({ ...(g.find(u => u.role === 'title') || g[0]), required: g.some(u => u.required), copies: g.length }))
    .sort((a, b) => a.index - b.index);
  const matched = units.map(u => ({ ...u, ...matchUnit(u.text, text, opts, tokens) }));
  // 6. A present unit the one-copy-each order assignment cannot place keeps its own best match (v1 set tau to 0).
  const content = alignContent(matched, text, tokens, opts).map(({ text: _t, alignment: _a, ...u }, i) => {
    if (!u.present || u.position !== null) return u;
    const m = matched[i];
    if (m.alignment.length) return { ...u, position: m.position, orderAlignment: m.alignment.map(p => p.output), occurrenceKind: 'own-match' };
    const start = text.indexOf(m.text);
    return { ...u, position: m.position, orderAlignment: tokens.flatMap((t, j) => t.end > start && t.start < start + m.text.length ? [j] : []), occurrenceKind: 'own-match-exact', occurrenceCharacters: [start, start + m.text.length] };
  });
  const required = content.filter(u => u.required), present = required.filter(u => u.present);
  if (!required.length) throw Error('reference-has-no-required-units');
  const contentRecall = present.length / required.length;
  const contentCharacterRecall = present.reduce((s, u) => s + u.characters, 0) / required.reduce((s, u) => s + u.characters, 0);
  const titles = content.filter(u => u.role === 'title');
  const titlePresent = titles.length > 0 && titles.every(u => u.present);
  const orderUnassignedUnits = present.filter(u => u.position === null).length;
  const orderTau = orderUnassignedUnits ? 0 : kendallTau(present.map(u => u.position));

  // 1. Protected content tokens: the occurrence each present unit was assigned. For an exact (short-unit) match only
  //    tokens wholly inside the matched characters are protected, so "cat" does not protect "concatenate".
  const isContent = new Set();
  for (const u of content) if (u.present) for (const j of u.orderAlignment || []) {
    const span = u.occurrenceCharacters;
    if (!/exact/.test(u.occurrenceKind || '') || !span || (tokens[j].start >= span[0] && tokens[j].end <= span[1])) isContent.add(j);
  }
  const fromUnits = new Set(), fromDuplicates = new Set(), perUnit = [];
  const mark = (set, from, length) => { let n = 0; for (let j = from; j < from + length; j++) if (!isContent.has(j) && !set.has(j)) { set.add(j); n++; } return n; };
  for (const u of reference.noise) {
    const k = tokenize(clean(u.text)).map(t => key(t.value));
    if (!k.length) continue;
    let marked = 0;
    if (k.length < opts.runTokens) {
      for (let i = 0; i + k.length <= keys.length; i++) if (k.every((v, q) => keys[i + q] === v)) marked += mark(fromUnits, i, k.length);
    } else {
      const grams = new Set();
      for (let i = 0; i + opts.runTokens <= k.length; i++) grams.add(k.slice(i, i + opts.runTokens).join('\u0001'));
      for (let i = 0; i + opts.runTokens <= keys.length; i++) if (grams.has(keys.slice(i, i + opts.runTokens).join('\u0001'))) marked += mark(fromUnits, i, opts.runTokens);
    }
    if (marked) perUnit.push({ id: u.id, tokens: marked });
  }
  // 5. Repeated text: of all copies of a dupTokens-word stretch, the one holding the most content is kept (else the
  //    first); every other copy that does not overlap it counts as clutter, before or after it.
  const occurrences = new Map();
  for (let i = 0; i + opts.dupTokens <= keys.length; i++) {
    const g = keys.slice(i, i + opts.dupTokens).join('\u0001');
    if (!occurrences.has(g)) occurrences.set(g, []);
    occurrences.get(g).push(i);
  }
  for (const starts of occurrences.values()) if (starts.length > 1) {
    const protectedIn = s => { let n = 0; for (let j = s; j < s + opts.dupTokens; j++) n += isContent.has(j); return n; };
    const keeper = starts.reduce((best, s) => protectedIn(s) > protectedIn(best) ? s : best, starts[0]);
    for (const s of starts) if (Math.abs(s - keeper) >= opts.dupTokens) mark(fromDuplicates, s, opts.dupTokens);
  }
  // Shares are of classified text only (content + clutter, by token characters): text the reference labels neither
  // way is reported apart, so a reader cannot dilute its clutter by adding unlabelled text.
  const clutter = new Set([...fromUnits, ...fromDuplicates]);
  const chars = set => [...set].reduce((s, j) => s + characterLength(tokens[j].value), 0);
  const tokenChars = tokens.reduce((s, t) => s + characterLength(t.value), 0);
  const classified = chars(new Set([...isContent, ...clutter]));
  const share = set => classified ? chars(set) / classified : 0;
  const clutterShare = share(clutter);
  const unclassifiedShare = tokenChars ? (tokenChars - classified) / tokenChars : 0;
  // 7. Page-type essentials, by role: a product page's price and a listing page's items are short, so character
  //    recall hides their loss. Every required price unit must be present; required item units need
  //    completeThreshold unit recall.
  const prices = required.filter(u => u.role === 'price'), items = required.filter(u => u.role === 'item');
  const pricePresent = prices.every(u => u.present);
  const itemRecall = items.length ? items.filter(u => u.present).length / items.length : 1;
  const base = contentCharacterRecall >= opts.completeThreshold && titlePresent && pricePresent && itemRecall >= opts.completeThreshold && orderTau >= opts.orderThreshold;
  const verdict = !base ? 'fail' : clutterShare <= opts.cleanClutter ? 'clean' : clutterShare <= opts.acceptableClutter ? 'acceptable' : 'fail';
  const reasons = [contentCharacterRecall < opts.completeThreshold && 'content', !titlePresent && 'title', !pricePresent && 'price', itemRecall < opts.completeThreshold && 'items', orderTau < opts.orderThreshold && 'order', clutterShare > opts.acceptableClutter && 'clutter'].filter(Boolean);
  return { scoringVersion: SCORING_VERSION, verdict, reasons, contentRecall, contentCharacterRecall, titlePresent, pricePresent, itemRecall, orderTau, orderUnassignedUnits,
    clutterShare, clutterFromUnitsShare: share(fromUnits), clutterFromDuplicatesShare: share(fromDuplicates), unclassifiedShare,
    outputCharacters: characterLength(text), outputTokens: tokens.length, requiredUnits: required.length, presentRequiredUnits: present.length,
    duplicateUnitsMerged: all.filter(u => u.text).length - units.length, emptiedRequiredUnits,
    clutterUnits: perUnit, missingRequired: required.filter(u => !u.present).map(u => u.id), thresholds: opts };
}
module.exports = { DEFAULTS, SCORING_VERSION, clean, key, score };
if (require.main === module) {
  const fs = require('node:fs');
  const [outputFile, referenceFile] = process.argv.slice(2);
  if (!referenceFile) { console.error('Usage: node score-v2.cjs OUTPUT REFERENCE'); process.exitCode = 1; }
  else console.log(JSON.stringify(score(fs.readFileSync(outputFile, 'utf8'), JSON.parse(fs.readFileSync(referenceFile, 'utf8')), { format: /\.html?$/i.test(outputFile) ? 'html' : 'text' }), null, 2));
}
