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
    const r = run('<h1>Title</h1><p>' + article + '</p><div hidden>' + article + '</div><span aria-hidden="true">Title</span><div style="display: none"><img alt=""></div><div aria-hidden="false">Shown</div>', ['hidden']);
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
        + '<div>Qty − 1 +</div><a>Add to Wishlist</a><div>Share this: Share on Facebook Tweet on Twitter</div><button>Add to cart $79.99</button>'
        + '<h2>Compare</h2><table><tr><td>Share</td></tr></table><p>Share your results with the community.</p>', ['widgets']);
    assert.equal(r.text, 'Mouse $79.99 Add to cart $79.99 Compare Share Share your results with the community.');
});

test('widgets: never touches code', () => {
    const r = run('<h1>API</h1><pre><code>next</code></pre>', ['widgets']);
    assert.equal(r.text, 'API next');
});

test('forms: removes a small lookup form, keeps a form showing prices (Adafruit volume prices)', () => {
    const r = run('<h1>Forecast</h1><p>' + article + '</p><form><label>Local forecast by City, St or ZIP code</label><input type="text"><button>Go</button></form>'
        + '<form><input type="number"> Qty Discount 1-9 $13.95 10-99 $12.56</form>', ['forms']);
    assert.equal(r.text, 'Forecast ' + article + ' Qty Discount 1-9 $13.95 10-99 $12.56');
});

test('marked: removes class-marked share/consent/menu blocks, keeps breadcrumbs, priced promo labels and footer-named content', () => {
    const r = run('<nav class="breadcrumb">Home Review Best pans</nav><p>' + article + '</p><aside class="share-buttons">Share this: Facebook</aside>'
        + '<div class="consent-placeholder">Want to see this?</div><div class="promo-price">Special Pricing $79.99</div><ul id="subMenuNav"><li>Current Hazards</li></ul>'
        + '<section class="cove-visualization__body-footer-section">Data table: Alabama 39.2</section><div class="sidebar-specs">Weight 12 g</div>', ['marked']);
    assert.equal(r.text, 'Home Review Best pans ' + article + ' Special Pricing $79.99 Data table: Alabama 39.2 Weight 12 g');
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

test('unknown parts are rejected; default runs every part', () => {
    assert.throws(() => run('<p>x</p>', ['nope']), /unknown-cleanup-part:nope/);
    const r = run('<h1>T</h1><p>' + article + '</p><div hidden>T</div><button>Add to cart</button>');
    assert.deepEqual(r.removed.map(x => x.part).sort(), ['hidden', 'widgets']);
});
