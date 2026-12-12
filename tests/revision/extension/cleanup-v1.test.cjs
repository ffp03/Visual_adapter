'use strict';
// Focused tests for extension/cleanup-v1.js (milestone 16): one case per part, modelled on the
// pages that failed for clutter on 2026-12-12, plus the guards.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const C = require('../../../extension/cleanup-v1.js');
const article = 'The article explains the method step by step, with measurements, figures and a worked example for readers.';
function run(html, parts) {
    // A space between tags, so textContent reads as words (as a reader would see the blocks).
    const doc = new JSDOM('<!doctype html><html><body>' + html.replace(/></g, '> <') + '</body></html>').window.document;
    const result = C.cleanup(doc, parts ? { parts } : undefined);
    return { text: doc.body.textContent.replace(/\s+/g, ' ').trim(), doc, removed: result.removed };
}

test('hidden: removes hidden copies of visible text and empty hidden nodes, keeps visible text', () => {
    const r = run('<h1>Title</h1><p>' + article + '</p><div hidden>' + article + '</div><span aria-hidden="true">' + article + '</span><div style="display: none"><img alt=""></div><div aria-hidden="false">Shown</div>', ['hidden']);
    assert.equal(r.text, 'Title ' + article + ' Shown');
    assert.equal(r.removed.length, 3);
});

test('hidden: keeps hidden content that is not shown elsewhere (CDC collapsed data table, eval-01)', () => {
    const r = run('<h1>Obesity maps</h1><p>' + article + '</p><section><div hidden><table><tr><td>Alabama</td><td>39.2</td></tr></table></div></section>', ['hidden']);
    assert.equal(r.text, 'Obesity maps ' + article + ' Alabama 39.2');
});

test('placeholders: removes the consent block around the notice, not the article around it (BBC eval-12)', () => {
    const notice = '<div class="box"><h4>Want to see this content?</h4><p>This page contains content provided by Squirrel. We ask for your permission before anything is loaded.</p><button>Allow</button></div>';
    const r = run('<h1>Pans</h1><div class="body"><p>' + article + '</p>' + notice + '<p>' + article + '</p></div>', ['placeholders']);
    assert.equal(r.text, 'Pans ' + article + ' ' + article);
    assert.equal(r.removed.length, 1);
});

test('placeholders: an embed notice inside a section with its own heading stops below that heading (Adafruit eval-14)', () => {
    const r = run('<h1>Sensor</h1><section><h2>Description</h2><p>' + article + '</p><div class="dnt"><p>This embedded content is from a site (www.youtube.com) that may set cookies.</p></div></section>', ['placeholders']);
    assert.equal(r.text, 'Sensor Description ' + article);
});

test('widgets: removes pure widget text (cart, wishlist, quantity, share) but keeps prices, headings and cells', () => {
    const r = run('<h1>Mouse</h1><p class="price">$79.99</p><div><button>Add to cart</button><span>Added to your cart</span> <span>Nothing added</span></div>'
        + '<div>Qty <button>−</button> 1 <button>+</button></div><a>Add to Wishlist</a><div>Share this: Share on Facebook Tweet on Twitter</div><button>Add to cart $79.99</button>'
        + '<h2>Compare</h2><table><tr><td>Share</td></tr></table><p>Share your results with the community.</p>', ['widgets']);
    assert.equal(r.text, 'Mouse $79.99 Add to cart $79.99 Compare Share Share your results with the community.');
});

test('widgets: never touches code', () => {
    const r = run('<h1>API</h1><pre><code>next</code></pre>', ['widgets']);
    assert.equal(r.text, 'API next');
});

test('forms are not a part: a readable checklist form stays under the default parts', () => {
    const r = run('<h1>Pancakes</h1><p>' + article + '</p><h2>Ingredients</h2><form><label><input type="checkbox">200 g flour</label><label><input type="checkbox">100 g butter</label></form>');
    assert.match(r.text, /200 g flour 100 g butter/);
    assert.throws(() => run('<p>x</p>', ['forms']), /unknown-cleanup-part:forms/);
});

test('marked: removes class-marked share/consent/menu blocks, keeps breadcrumbs, priced promo labels and footer-named content', () => {
    const r = run('<nav class="breadcrumb">Home Review Best pans</nav><p>' + article + '</p><aside class="share-buttons">Share this: Facebook</aside>'
        + '<div class="consent-placeholder">Want to see this?</div><div class="promo-price">Special Pricing $79.99</div><ul id="subMenuNav"><li>Current Hazards</li></ul>'
        + '<section class="cove-visualization__body-footer-section">Data table: Alabama 39.2</section><div class="sidebar-specs">Weight 12 g</div>'
        + '<div class="c-tabs-nav">Rip Current Statement</div>', ['marked']);
    assert.equal(r.text, 'Home Review Best pans ' + article + ' Special Pricing $79.99 Data table: Alabama 39.2 Weight 12 g Rip Current Statement');
});

test('related: removes a heading-led container (Logitech "Items we suggest")', () => {
    const r = run('<h1>Lift</h1><p>$79.99</p><p>' + article + '</p><div class="grid"><h2>Items we suggest</h2><div>MX Keys Mini $99.99</div></div><p>Warranty: two years.</p>', ['related']);
    assert.equal(r.text, 'Lift $79.99 ' + article + ' Warranty: two years.');
});

test('related: in a flat body, removes the heading and its siblings up to the next heading of the same rank', () => {
    const r = run('<h1>Pans</h1><div><h2>Ceramic pans</h2><p>' + article + '</p><h3>More pan reviews and related content</h3><ul><li>Best frying pans</li></ul><p>Best skillets</p><h2>How we tested</h2><p>We cooked eggs.</p></div>', ['related']);
    assert.equal(r.text, 'Pans Ceramic pans ' + article + ' How we tested We cooked eggs.');
});

test('related: an ordinary heading that starts with "Related" words inside prose is not matched mid-text', () => {
    const r = run('<h1>Topology</h1><h2>Topology and related fields</h2><p>' + article + '</p>', ['related']);
    assert.equal(r.text, 'Topology Topology and related fields ' + article);
});

test('duplicates: removes a later exact copy (responsive caption), keeps the first, never splits code', () => {
    const caption = 'Symmetry Drawing No. 123, April 1964, ink and watercolor, 9 by 9 inches, private collection';
    const line = 'current_user: Annotated[User, Depends(get_current_active_user)] = None # sixty characters plus';
    const r = run('<h1>Escher</h1><figure><p class="spec">' + caption + '</p></figure><div class="hide--s"><p class="spec">' + caption + '</p></div>'
        + '<pre><code><span>' + line + '</span>\n<span>x = 1</span>\n<span>' + line + '</span></code></pre>', ['duplicates']);
    assert.equal(r.text.split(caption).length - 1, 1);
    assert.equal(r.text.split(line).length - 1, 2);
});

test('guards: never removes the first h1, the first price, or more than half of the text', () => {
    const r = run('<div hidden><h1>Product name</h1></div><div aria-hidden="true"><p>$12.95</p></div><div aria-hidden="true"><p>' + article + ' ' + article + '</p></div><p>Short.</p>', ['hidden']);
    assert.match(r.text, /Product name/);
    assert.match(r.text, /\$12\.95/);
    assert.match(r.text, /worked example/);
});

test('review of the 120-page ablation: math fragments, feature sections, FAQ headings and forum quotes stay', () => {
    // eval-11: tiny hidden math pieces also occur in visible text.
    let r = run('<h1>Groups</h1><p>λ1 = 1 and λ2 = 1. ' + article + '</p><nobr aria-hidden="true">=</nobr><nobr aria-hidden="true">1</nobr>', ['hidden']);
    assert.equal(r.removed.length, 0);
    // eval-26: "Discover more features" leads real feature sections.
    r = run('<h1>Mouse</h1><p>$49.99</p><h2>Discover more features</h2><section><h3>Switches</h3><p>' + article + '</p></section>', ['related']);
    assert.match(r.text, /Switches/);
    // eval-20: FAQ question headings with nav-like ids, repeated in a jump list.
    const q = 'Do you have to be a U.S. citizen to apply for the Astronaut Candidate Program?';
    r = run('<h1>FAQ</h1><ul class="toc"><li>' + q + '</li></ul><h2 id="hds-sidebar-nav-3">' + q + '</h2><p>' + article + '</p>', ['marked', 'duplicates']);
    assert.equal(r.text.split(q).length - 1, 2);
    // eval-28: a reply quoting an earlier post.
    const post = 'We are setting a window of six months for a PEP to be submitted and resolved by the council.';
    r = run('<h1>Thread</h1><p>' + post + '</p><div class="reply"><blockquote>' + post + '</blockquote><p>I agree.</p></div>', ['duplicates']);
    assert.equal(r.text.split(post).length - 1, 2);
    // eval-01: two data tables with the same header row.
    const head = '<thead><tr><th>Location, sorted by location in ascending order</th><th>Age-adjusted prevalence (%)</th></tr></thead>';
    r = run('<h1>Sleep</h1><table>' + head + '<tbody><tr><td>Alabama</td><td>39</td></tr></tbody></table><table>' + head + '<tbody><tr><td>Maine</td><td>31</td></tr></tbody></table>', ['duplicates']);
    assert.equal(r.removed.length, 0);
});

// Codex review of cleanup-v1, 2026-12-12: one case per accepted finding.
const B = '<p>' + 'Background. '.repeat(80) + '</p>';
test('review 1: nothing inside the first h1 is removed', () => {
    const r = run(B + '<h1><span class="share-title">Shared kitchens</span></h1>');
    assert.match(r.text, /Shared kitchens/);
});
test('review 2: a hidden copy never stands in for the visible one', () => {
    const p = 'Each request must include its own transaction identifier before it can be accepted.';
    const r = run('<div hidden><h1>T</h1><p>' + p + '</p></div><h1>T</h1><p>' + p + '</p>');
    assert.ok(r.doc.querySelectorAll('p').length >= 1);
    assert.ok([...r.doc.querySelectorAll('p')].some(x => !x.closest('[hidden]')));
});
test('review 3: a placeholder does not take the recipe step next to it', () => {
    const r = run(B + '<section><p>Drain the pasta and reserve one cup of cooking water.</p><div>Click to load the video</div></section>');
    assert.match(r.text, /Drain the pasta/);
    assert.doesNotMatch(r.text, /Click to load/);
});
test('review 4: a related wrapper stops at the next heading of the same rank', () => {
    const r = run(B + '<section><h2>Related articles</h2><p>Other reading</p><h2>Method</h2><p>Mix flour with water.</p></section>');
    assert.match(r.text, /Method Mix flour with water\./);
    assert.doesNotMatch(r.text, /Other reading/);
    // Card titles that are wholly links do not stop it (Logitech "Items we suggest", eval-25).
    const s2 = run('<h1>Lift</h1><p>$79.99</p>' + B + '<div><h2>Items we suggest</h2><div><h2><a href="/k">MX Keys Mini</a></h2><p>Keyboard $99.99</p></div><div><h2><a href="/w">Wave Keys</a></h2><p>Keyboard $69.99</p></div></div><h2>Specs</h2><p>Weight 125 g</p>');
    assert.doesNotMatch(s2.text, /MX Keys|Wave Keys/);
    assert.match(s2.text, /Specs Weight 125 g/);
    const s3 = run('<h1>Pans</h1>' + B + '<div><h4>You may also like</h4><a href="/c"><h4>Summer-in-winter chicken</h4></a><a href="/p"><h4>Pizza Margherita</h4></a></div><h4>Method</h4><p>Heat the pan.</p>');
    assert.doesNotMatch(s3.text, /chicken|Margherita/);
    assert.match(s3.text, /Method Heat the pan\./);
});
test('review 5: wrapped quotes and repeated tables are not removed as copies', () => {
    const q = 'Use a separate transaction for every record so failed writes can be retried safely.';
    let r = run(B + '<p>' + q + '</p><div><blockquote>' + q + '</blockquote></div>');
    assert.equal(r.text.split(q).length - 1, 2);
    const table = '<table><tr><td>Monday opening hours are nine to five for every branch office</td></tr></table>';
    r = run(B + '<h2>Toronto</h2>' + table + '<h2>Ottawa</h2>' + table);
    assert.equal(r.doc.querySelectorAll('table').length, 2);
});
test('review 6: class words that name content (cookie-recipe, social-history) do not remove it', () => {
    const r = run(B + '<div class="cookie-recipe"><ul><li>200 g flour</li><li>100 g butter</li></ul></div><div class="social-history"><p>Guilds met weekly.</p></div>');
    assert.match(r.text, /200 g flour 100 g butter Guilds met weekly\./);
});
test('review 8: headings only partly like a recommendation stay', () => {
    const r = run(B + '<h2>Recommended substitutions</h2><p>Replace one egg with 60 g applesauce.</p><h2>Related work</h2><p>Smith (2020) measured this.</p><h2>Storage</h2><p>Refrigerate overnight.</p>');
    assert.match(r.text, /Replace one egg/);
    assert.match(r.text, /Smith \(2020\)/);
});
test('review 9: a price split over two spans is protected; other currencies count', () => {
    let r = run(B + '<h2>Subscription</h2><p><span>$</span><span class="share-price">19.99</span></p>');
    assert.match(r.text, /\$ 19\.99/);
    r = run(B + '<h2>Plan</h2><p><span class="menu-price">₹499</span></p>');
    assert.match(r.text, /₹499/);
});
test('review 10: placeholder phrases inside code examples stay', () => {
    const r = run(B + '<h2>HTML fallback example</h2><pre><code>Your browser does not support video.</code></pre>');
    assert.match(r.text, /Your browser does not support video\./);
});
test('review 11: list facts with widget words stay; word boundaries hold', () => {
    const r = run(B + '<h2>Order details</h2><ul><li>Quantity 12</li><li>Save</li><li>printx</li></ul>');
    assert.match(r.text, /Quantity 12 Save printx/);
});

test('unknown parts are rejected; default runs every part', () => {
    assert.throws(() => run('<p>x</p>', ['nope']), /unknown-cleanup-part:nope/);
    const r = run('<h1>T</h1><p>' + article + '</p><div hidden>' + article + '</div><button>Add to cart</button>');
    assert.deepEqual(r.removed.map(x => x.part).sort(), ['hidden', 'widgets']);
});

test('final ablation: a link inside a sentence stays even when its title is listed earlier (forum eval-28-p4)', () => {
    const title = 'Community perspectives on the JIT: experiences, expectations, and concerns';
    const r = run('<h1>JIT</h1><ul><li><a class="track-link">' + title + '</a></li></ul><p>' + article + '</p>'
        + '<p>Have your say here: <a class="inline-onebox">' + title + '</a></p>'
        + '<div class="card"><p>' + title + '</p></div>', ['duplicates']);
    assert.match(r.text, new RegExp('Have your say here: ' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(r.text.split(title).length - 1, 2); // the stand-alone card copy is still removed
});

test('flag: reports what cleanup would remove, maps it to the given nodes, and leaves the DOM unchanged (16b)', () => {
    const doc = new JSDOM('<!doctype html><body><div id="out"><h1>Mug</h1><p>' + article + '</p><button class="cart">Add to cart</button>'
        + '<section class="share-bar"><a>Share</a> <a>Email</a></section></div></body>').window.document;
    const out = doc.getElementById('out'), detached = doc.createElement('div');
    detached.innerHTML = out.innerHTML;
    for (const root of [out, detached, doc]) {
        const before = root.nodeType === 9 ? root.body.innerHTML : root.innerHTML;
        const flags = C.flag(root);
        assert.ok(flags.some(f => /Share/.test(f.fullText)) && flags.every(f => ['marked', 'widgets'].includes(f.part)));
        for (const f of flags) assert.ok(f.node && (root.nodeType === 9 ? root.body : root).contains(f.node), 'maps back to the given DOM');
        assert.equal(flags.find(f => f.part === 'widgets').node.tagName, 'BUTTON');
        assert.equal(root.nodeType === 9 ? root.body.innerHTML : root.innerHTML, before);
    }
});

test('version d: a title with a digit does not make its block "the price"; the cart button beside it is removed', () => {
    const r = run('<main><p>' + article + '</p><div class="head"><h1>Distance Sensor 1</h1><div class="product-price"><span>$12.51</span></div>'
        + '<div class="actions"><button id="add-btn">Add to Cart</button></div></div></main>');
    assert.match(r.text, /Distance Sensor 1 \$12\.51/);
    assert.doesNotMatch(r.text, /Add to Cart/);
    const split = run('<main><h1>Mug 2</h1><p>' + article + '</p><div class="price"><span>$</span><span>19.99</span></div><button>Add to Cart</button></main>');
    assert.match(split.text, /\$ 19\.99/);
});
