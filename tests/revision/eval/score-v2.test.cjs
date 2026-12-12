'use strict';
// Focused tests for scorer v2 (milestone 15); each case mirrors a page judged by eye on 2026-12-12.
const test = require('node:test');
const assert = require('node:assert/strict');
const { score, clean } = require('./score-v2.cjs');
const words = (prefix, n) => Array.from({ length: n }, (_, i) => prefix + i).join(' ');
const body = words('w', 40);

test('1 content precedence: content repeated inside a clutter unit is not clutter (NumPy)', () => {
  const topics = 'Array creation Indexing on ndarrays I/O with NumPy Data types Broadcasting Copies and views';
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'NumPy fundamentals' }, { id: 'l', role: 'list', required: true, text: topics }],
    noise: [{ id: 'side', text: 'Sidebar ' + topics + ' Search Ctrl K' }] };
  const r = score('NumPy fundamentals ' + topics, ref);
  assert.equal(r.clutterShare, 0); assert.equal(r.verdict, 'clean');
  const r2 = score('NumPy fundamentals ' + topics + ' Sidebar ' + topics + ' Search Ctrl K', ref);
  assert.ok(r2.clutterShare > 0.4, 'the sidebar copy itself is clutter');
});

test('2 clutter counts every copy, and no scattered single-word matches (BBC, NPS)', () => {
  const consent = 'Want to see this content? This page contains content provided by Squirrel. We ask for your permission';
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'Best pans' }, { id: 'b', role: 'body', required: true, text: body }], noise: [{ id: 'c', text: consent }] };
  const once = score(['Best pans', body, consent].join(' '), ref), five = score(['Best pans', body, consent, consent, consent, consent, consent].join(' '), ref);
  assert.equal(five.clutterUnits[0].tokens, 5 * once.clutterUnits[0].tokens);
  const scattered = { content: ref.content, noise: [{ id: 'n', text: 'w3 alpha w9 beta w17 gamma w25 delta w33 epsilon' }] };
  assert.equal(score(['Best pans', body].join(' '), scattered).clutterShare, 0);
  const shortUnit = { content: ref.content, noise: [{ id: 's', text: 'Add to cart' }] };
  assert.equal(score(['Best pans', body, 'Add to cart.', 'add to cart'].join(' '), shortUnit).clutterUnits[0].tokens, 6);
});

test('3 anchor glyphs and curly quotes are cleaned on both sides (Django, Vue, OCaml)', () => {
  assert.equal(clean('How to deploy with ASGI¶'), 'How to deploy with ASGI');
  assert.equal(clean('Class and Style Bindings ​'), 'Class and Style Bindings');
  assert.equal(clean('Heading # next'), 'Heading next');
  assert.equal(clean('“pixel_format” it’s'), '"pixel_format" it\'s');
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'How to deploy with ASGI¶' }, { id: 'b', role: 'body', required: true, text: body }], noise: [] };
  const r = score('How to deploy with ASGI ' + body, ref);
  assert.equal(r.titlePresent, true); assert.equal(r.verdict, 'clean');
});

test('4 identical required units count once for order (Pimoroni)', () => {
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'Active Cooler' }, { id: 's', role: 'specs', required: true, text: 'Active Cooler' }, { id: 'b', role: 'body', required: true, text: body }], noise: [] };
  const r = score('Active Cooler ' + body, ref);
  assert.equal(r.orderTau, 1); assert.equal(r.orderUnassignedUnits, 0);
});

test('5 repeated output text beyond the first copy is clutter, also when the reference lists it twice (Logitech)', () => {
  const slide = 'Rest your hand on a softly textured grip with easy access to buttons';
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'Lift' }, { id: 'a', role: 'body', required: true, text: slide }, { id: 'b', role: 'body', required: true, text: slide }, { id: 'c', role: 'body', required: true, text: body }], noise: [] };
  const r = score(['Lift', slide, body, slide].join(' '), ref);
  assert.ok(r.clutterFromDuplicatesShare > 0.1, String(r.clutterFromDuplicatesShare));
  assert.equal(score(['Lift', slide, body].join(' '), { ...ref, content: [ref.content[0], ref.content[1], ref.content[3]] }).clutterShare, 0);
});

test('6 a present unit that cannot be placed keeps its own position instead of tau 0', () => {
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'Title' }, { id: 'a', role: 'body', required: true, text: words('a', 20) }, { id: 'b', role: 'body', required: true, text: words('b', 20) }], noise: [] };
  const r = score(['Title', words('a', 20), words('b', 20)].join(' '), ref);
  assert.equal(r.orderTau, 1);
});

test('7 page-type essentials: price and listing items', () => {
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'Kit' }, { id: 'p', role: 'price', required: true, text: '$8.00' }, { id: 'b', role: 'description', required: true, text: body }], noise: [] };
  assert.equal(score('Kit $8.00 ' + body, ref).verdict, 'clean');
  const noPrice = score('Kit ' + body, ref);
  assert.equal(noPrice.verdict, 'fail'); assert.deepEqual(noPrice.reasons, ['price']);
  const items = Array.from({ length: 20 }, (_, i) => ({ id: 'i' + i, role: 'item', required: true, text: 'Item number ' + i }));
  const list = { content: [{ id: 't', role: 'title', required: true, text: 'Index' }, ...items, { id: 'b', role: 'body', required: true, text: words('x', 300) }], noise: [] };
  const r = score(['Index', ...items.slice(0, 17).map(u => u.text), words('x', 300)].join(' '), list);
  assert.ok(r.contentCharacterRecall >= 0.95); assert.equal(r.verdict, 'fail'); assert.deepEqual(r.reasons, ['items']);
});

test('bands: clean <= 5%, acceptable <= 15%, fail above', () => {
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'T' }, { id: 'b', role: 'body', required: true, text: body }], noise: [{ id: 'n', text: words('n', 30) }] };
  const out = k => score(['T', body, words('n', 30).split(' ').slice(0, k).join(' ')].join(' '), ref);
  assert.equal(out(0).verdict, 'clean'); assert.equal(out(6).verdict, 'acceptable'); assert.equal(out(30).verdict, 'fail');
});

// Regression cases from the Codex review of 2026-12-12 (findings numbered as in that review).
const W = (p, n) => words(p, n);
test('review 1: a repeated copy before the content copy is counted too', () => {
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'Title' }, { id: 'b', role: 'body', required: true, text: W('w', 8) }], noise: [] };
  const after = score(['Title', W('w', 8), W('w', 8)].join(' '), ref), before = score([W('w', 8), 'Title', W('w', 8)].join(' '), ref);
  assert.ok(after.clutterShare > 0.4); assert.ok(Math.abs(before.clutterShare - after.clutterShare) < 0.05, `${before.clutterShare} ${after.clutterShare}`);
});
test('review 2: an ignored duplicate does not move the order assignment', () => {
  const ref = { content: ['Title', 'Alpha', 'Alpha', 'Beta', 'Gamma'].map((t, i) => ({ id: 'u' + i, role: i ? 'body' : 'title', required: true, text: t })), noise: [] };
  assert.equal(score('Title Alpha Beta Gamma Alpha Beta', ref).orderTau, 1);
});
test('review 3: duplicate reference units count once in recall', () => {
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'Title' }, ...[1, 2, 3, 4].map(i => ({ id: 'b' + i, role: 'body', required: true, text: W('w', 40) })), { id: 's', role: 'body', required: true, text: 'Critical safety warning' }], noise: [] };
  const r = score('Title ' + W('w', 40), ref);
  assert.ok(r.contentCharacterRecall < 0.95); assert.equal(r.verdict, 'fail');
});
test('review 4: unlabelled extra text does not dilute clutter', () => {
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'Title' }, { id: 'b', role: 'body', required: true, text: W('x', 10) }], noise: [{ id: 'n', text: W('n', 10) }] };
  const plain = score(['Title', W('x', 10), W('n', 10)].join(' '), ref), padded = score(['Title', W('x', 10), W('n', 10), W('unrelated', 100)].join(' '), ref);
  assert.equal(plain.clutterShare, padded.clutterShare); assert.ok(padded.unclassifiedShare > 0.5);
});
test('review 6: a unit placed by the fallback is protected from clutter', () => {
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'Title' }, { id: 'a', role: 'body', required: true, text: 'Alpha' }, { id: 'p', role: 'body', required: true, text: 'Alpha beta gamma delta epsilon' },
    ...Array.from({ length: 20 }, (_, i) => ({ id: 'u' + i, role: 'body', required: true, text: 'Unique' + i }))], noise: [{ id: 'n', text: 'Alpha beta gamma delta epsilon' }] };
  const r = score(['Title', 'Alpha beta gamma delta epsilon', ...Array.from({ length: 20 }, (_, i) => 'Unique' + i)].join(' '), ref);
  assert.equal(r.clutterShare, 0);
});
test('review 7: duplicates without ids; an optional label does not take the title', () => {
  const noIds = { content: ['Title', 'Alpha', 'Alpha'].map((t, i) => ({ role: i ? 'body' : 'title', required: true, text: t })), noise: [] };
  assert.equal(score('Title Alpha', noIds).orderTau, 1);
  const label = { content: [{ id: 'l', role: 'label', required: false, text: 'Title' }, { id: 't', role: 'title', required: true, text: 'Title' }, { id: 'b', role: 'body', required: true, text: body }], noise: [] };
  assert.equal(score('Title ' + body, label).titlePresent, true);
});
test('review 8: a short unit does not protect a longer token that contains it', () => {
  const ref = { content: [{ id: 't', role: 'title', required: true, text: 'Title' }, { id: 'b', role: 'body', required: true, text: 'cat' }], noise: [{ id: 'n', text: 'concatenate' }] };
  assert.ok(score('Title concatenate', ref).clutterShare > 0.5);
});
test('review 10: malformed references are rejected', () => {
  assert.throws(() => score('Title', { content: [{ role: 'title', required: true, text: 'Title' }, { role: 'body', required: 'true', text: 'MUST KEEP' }], noise: [] }), /invalid-reference-required/);
});
