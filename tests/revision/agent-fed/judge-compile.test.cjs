'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { compile, selectorCandidates } = require('../../../backend/agent-fed/judge-compile.cjs');
const v3 = require('../../../extension/procedure-v3.js');

const hostname = 'shop.example';
const model = 'test-model';
const createdAt = '2026-12-13T00:00:00Z';

function pair(template) {
    return [1, 2].map(n => new JSDOM(`<!doctype html>${template(n)}`, {
        url: `https://${hostname}/product/${n}`,
    }).window.document);
}

function mark(doc, roles) {
    return new Map(Object.entries(roles).map(([selector, role]) => {
        const element = doc.querySelector(selector);
        assert.ok(element, `Missing fixture element ${selector}`);
        return [element, role];
    }));
}

function judge(pages, labels) {
    return compile({ pages, labels, hostname, model, createdAt });
}

function render(pages, rule) {
    assert.ok(rule);
    return pages.map(doc => {
        assert.deepEqual(v3.validate(rule, doc), { accepted: true, reasons: [] });
        for (const anchor of rule.applicability.anchors) {
            assert.equal(v3.matches(doc, anchor.selector).length, 1);
        }
        for (const region of rule.regions) {
            assert.equal(doc.querySelectorAll(region.selector).length, 1);
        }
        return v3.norm(v3.render(doc, rule).textContent);
    });
}

function product(n, extraWrapperClass = '') {
    return `<header class="product-header"><h1 class="product-title">Precision sensor ${n}</h1></header>
        <div class="page-shell ${extraWrapperClass}"><main class="product-page">
            <section class="details">Sensor ${n} measures distance in narrow spaces.</section>
            <section class="related-products" id="grid-${100 + n}">Visit the catalogue for other sensor models, batch ${n}.</section>
            <aside class="share-bar" id="toolbar-${200 + n}">Share this sensor with your engineering colleagues on network ${n}.</aside>
            <aside class="warranty">The warranty for sensor ${n} lasts three years.</aside>
        </main></div>`;
}

const productRoles = {
    '.product-title': 'title', '.details': 'content', '.warranty': 'content',
    '.related-products': 'clutter', 'aside.share-bar': 'clutter',
};

test('a product rule keeps the separate header title and excludes related products and sharing by class', () => {
    const pages = pair(n => product(n));
    const result = judge(pages, pages.map(doc => mark(doc, productRoles)));
    const { rule, notes } = result;
    const output = render(pages, rule);

    assert.deepEqual(rule.regions.map(({ role }) => role), ['title', 'body']);
    assert.equal(rule.applicability.anchors[0].selector, rule.regions[1].selector);
    assert.deepEqual(rule.provenance, { model, inductionPages: 2, createdAt });
    assert.equal(rule.name, 'judged');
    assert.deepEqual(rule.reveal, []);
    assert.deepEqual(new Set(rule.exclude), new Set(['.related-products', '.share-bar']));
    assert.deepEqual(notes, []);
    for (const [i, text] of output.entries()) {
        assert.match(text, new RegExp(`^Precision sensor ${i + 1}.*measures distance.*warranty`));
        assert.doesNotMatch(text, /catalogue|Share this sensor/);
        assert.deepEqual(result.pages[i], { lostProtected: [], keptClutter: [], keptClutterChars: 0, outputChars: text.length });
    }
});

test('exclusion generalises to an unlabelled page and is scoped when a broad match would drop its region', () => {
    const pages = pair(n => product(n, n === 2 ? 'share-bar' : ''));
    const labels = [mark(pages[0], productRoles), new Map()];
    const { rule, pages: scores } = judge(pages, labels);
    const output = render(pages, rule);

    assert.ok(rule.exclude.includes('aside.share-bar'));
    assert.ok(!rule.exclude.includes('.share-bar'));
    assert.match(output[1], /Precision sensor 2.*Sensor 2 measures distance/);
    assert.doesNotMatch(output[1], /catalogue|Share this sensor/);
    for (const selector of rule.exclude) {
        for (const match of pages[0].querySelectorAll(selector)) {
            for (const [node, role] of labels[0]) {
                if (role !== 'clutter') assert.ok(!match.contains(node) && !node.contains(match));
            }
        }
    }
    assert.deepEqual(scores[1], { lostProtected: [], keptClutter: [], keptClutterChars: 0, outputChars: output[1].length });
});

test('a custom add-on list is excluded from a buy box that retains its price', () => {
    const pages = pair(n => `<main class="product-page"><div class="buy-box">
        <span itemprop="price">$${n}9.99</span>
        <convx-addons>Buy the optional mounting kit and extra cables for model ${n}.</convx-addons>
        <p class="delivery">This device ${n} ships in a shockproof box.</p>
    </div></main>`);
    const { rule, pages: scores } = judge(pages, pages.map(doc => mark(doc, {
        '[itemprop="price"]': 'price', 'convx-addons': 'clutter', '.delivery': 'content',
    })));
    const output = render(pages, rule);

    assert.deepEqual(rule.regions.map(({ role }) => role), ['body']);
    assert.deepEqual(rule.exclude, ['convx-addons']);
    assert.match(output[0], /\$19\.99.*shockproof box/);
    assert.match(output[1], /\$29\.99.*shockproof box/);
    assert.ok(output.every(text => !text.includes('optional mounting kit')));
    assert.ok(scores.every(score => score.lostProtected.length === 0));
});

test('bare body cannot serve as the region when protected blocks only share that ancestor', () => {
    const pages = pair(n => `<header class="intro">Introduction to sensor ${n}.</header>
        <main class="details">Technical details for sensor ${n}.</main>`);
    const labels = pages.map(doc => mark(doc, { '.intro': 'content', '.details': 'content' }));
    const { rule, notes, pages: scores } = judge(pages, labels);

    assert.equal(rule, null);
    assert.match(notes.join(' '), /No shared body region selector/);
    assert.deepEqual(scores[0].lostProtected, [...labels[0].keys()]);
    assert.equal(scores[0].outputChars, 0);
});

test('a shared body identity makes a body-wide region valid', () => {
    const pages = pair(n => `<body class="product-layout"><header class="intro">Introduction to sensor ${n}.</header>
        <main class="details">Technical details for sensor ${n}.</main>
        <div class="share-bar">Share details about sensor ${n} across your entire organisation.</div></body>`);
    const { rule } = judge(pages, pages.map(doc => mark(doc, {
        '.intro': 'content', '.details': 'content', '.share-bar': 'clutter',
    })));
    const output = render(pages, rule);

    assert.equal(rule.regions[0].selector, 'body.product-layout');
    assert.deepEqual(rule.exclude, ['.share-bar']);
    assert.match(output[1], /Introduction to sensor 2.*Technical details for sensor 2/);
    assert.doesNotMatch(output[1], /entire organisation/);
});

test('a class shared with protected content is unsafe and retained clutter is measured', () => {
    const pages = pair(n => `<main class="article-page">
        <p class="shared">The opening paragraph explains the sensor ${n}.</p>
        <p class="shared">Purchase another subscription\n  to support project ${n}.</p>
        <p class="shared">The final paragraph gives cautions for sensor ${n}.</p>
    </main>`);
    const labels = pages.map(doc => {
        const [first, ad, last] = doc.querySelectorAll('.shared');
        return new Map([[first, 'content'], [ad, 'clutter'], [last, 'content']]);
    });
    const { rule, notes, pages: scores } = judge(pages, labels);
    render(pages, rule);

    assert.deepEqual(rule.exclude, []);
    assert.equal(notes.length, 2);
    assert.ok(notes.every(note => note.includes('No safe selector')));
    for (const [i, score] of scores.entries()) {
        const [, ad] = pages[i].querySelectorAll('.shared');
        assert.deepEqual(score.lostProtected, []);
        assert.deepEqual(score.keptClutter, [ad]);
        assert.equal(score.keptClutterChars, v3.norm(ad.textContent).length);
    }
});

test('nested labels prevent exclusions both inside protected blocks and around them', () => {
    const pages = pair(n => `<main class="article-page">
        <div class="outer-clutter">An announcement for this week's promotion ${n}.
            <section class="protected">The buyer must read these instructions for sensor ${n}.
                <p class="inner-clutter">Find special offers in our monthly circular ${n}.</p>
            </section>
        </div><p class="details">Technical details for sensor ${n}.</p>
    </main>`);
    const { rule, pages: scores } = judge(pages, pages.map(doc => mark(doc, {
        '.outer-clutter': 'clutter', '.inner-clutter': 'clutter', '.protected': 'content', '.details': 'content',
    })));
    render(pages, rule);

    assert.deepEqual(rule.exclude, []);
    assert.deepEqual(scores[0].lostProtected, []);
    assert.deepEqual(scores[0].keptClutter, [...pages[0].querySelectorAll('.outer-clutter, .inner-clutter')]);
});

test('selector candidates skip state, numeric, and hashed tokens and quote special classes', () => {
    const pages = pair(n => `<main class="product-page"><convx-addons id="module-deadbeef"
        class="add-ons md:grid special-panel active open is-ready has-stock show selected hidden visible current js-hook widget-${123 + n} card-a1b2c3 sc-bdfCDU"
        role="complementary" itemprop="description">Extras for model ${n}.</convx-addons>
        <p id="sensor-details">Main details ${n}.</p></main>`);
    for (const doc of pages) {
        const element = doc.querySelector('convx-addons');
        const candidates = selectorCandidates(element, doc);
        assert.equal(candidates[0], 'convx-addons');
        for (const selector of ['.add-ons', 'convx-addons.add-ons.special-panel', 'convx-addons[class~="md:grid"]',
            'convx-addons[role="complementary"]', 'convx-addons[itemprop="description"]']) {
            assert.ok(candidates.includes(selector), selector);
        }
        for (const selector of candidates) {
            assert.ok(v3.validSelector(selector, doc));
            assert.ok(element.matches(selector));
            assert.doesNotMatch(selector, /deadbeef|active|open|is-ready|has-stock|show|selected|hidden|visible|current|js-hook|widget-\d|a1b2c3|sc-bdfCDU/i);
        }
        assert.ok(selectorCandidates(doc.querySelector('p'), doc).includes('#sensor-details'));
    }
});

test('descendant selectors preserve the smallest region when its class repeats on the unlabelled page', () => {
    const pages = pair(n => `<main class="product-page">
        <article class="details"><p class="copy">The sensor ${n} needs three AA cells.</p></article>
        <aside class="recommendations">${n === 2 ? '<p class="copy">Other products have better batteries.</p>' : '<p>Compare other products here.</p>'}</aside>
    </main>`);
    const { rule } = judge(pages, [mark(pages[0], { '.copy': 'content' }), new Map()]);
    const output = render(pages, rule);

    assert.match(rule.regions[0].selector, / /);
    assert.equal(pages[1].querySelector(rule.regions[0].selector), pages[1].querySelector('article .copy'));
    assert.equal(output[1], 'The sensor 2 needs three AA cells.');
});

test('three disjoint regions put the title first and the remaining regions in page-one order', () => {
    const pages = pair(n => `<div class="store-page">
        <main class="details">Technical information for sensor ${n}.</main>
        <aside class="offer"><span itemprop="price">$${n}2</span></aside>
        <header><h1 class="product-title">Precision sensor ${n}</h1></header>
        <p>An unrelated announcement about the annual vendor summit ${n}.</p>
    </div>`);
    const { rule } = judge(pages, pages.map(doc => mark(doc, {
        '.details': 'content', '[itemprop]': 'price', '.product-title': 'title', 'p': 'clutter',
    })));
    const output = render(pages, rule);

    assert.deepEqual(rule.regions.map(({ role }) => role), ['title', 'body', 'price']);
    assert.deepEqual(rule.exclude, []);
    assert.match(output[0], /^Precision sensor 1.*Technical information.*\$12$/);
});

test('a bare landmark can use a separate identity anchor, and requires one to exist', () => {
    const withAnchor = pair(n => `<header class="product-heading">Sensor ${n}</header><main>Details for sensor ${n}.</main>`);
    const result = judge(withAnchor, withAnchor.map(doc => mark(doc, { 'main': 'content' })));
    render(withAnchor, result.rule);
    assert.equal(result.rule.regions[0].selector, 'main');
    assert.equal(result.rule.applicability.anchors[0].selector, 'header.product-heading');

    const withoutAnchor = pair(n => `<main>Details for sensor ${n}.</main>`);
    const missing = judge(withoutAnchor, withoutAnchor.map(doc => mark(doc, { 'main': 'content' })));
    assert.equal(missing.rule, null);
    assert.deepEqual(missing.notes, ['No shared identity anchor.']);
});

test('renderer-dropped noise is not targeted and unavoidable protected loss is reported', () => {
    const pages = pair(n => `<main class="product-page">
        <section class="details">This explains the technical specifications for sensor ${n}.</section>
        <footer><h2 class="safety-title">Safety instructions for sensor ${n}.</h2></footer>
        <div role="contentinfo" class="copyright">Copyright statement and legal contact details for vendor ${n}.</div>
    </main>`);
    const { rule, notes, pages: scores } = judge(pages, pages.map(doc => mark(doc, {
        '.details': 'content', '.safety-title': 'title', '.copyright': 'clutter',
    })));
    const output = render(pages, rule);

    assert.deepEqual(rule.exclude, []);
    assert.equal(notes.length, 1);
    assert.match(notes[0], /Every valid variant loses protected text.*2 protected/);
    assert.deepEqual(scores[1].lostProtected, [pages[1].querySelector('.safety-title')]);
    assert.deepEqual(scores[1].keptClutter, []);
    assert.doesNotMatch(output[1], /Safety instructions|Copyright statement/);
});

test('one ancestor exclusion covers multiple clutter blocks and favours a class over an equally short id', () => {
    const pages = pair(n => `<main class="product-page">
        <p class="intro">Introduction to sensor ${n}.</p>
        <div class="bundle" id="upsell">
            <p class="battery-offer">Buy an extended battery pack for model ${n}.</p>
            <p class="case-offer">Add a protective carrying case for model ${n}.</p>
        </div>
        <p class="details">Read the technical details about sensor ${n}.</p>
    </main>`);
    const { rule } = judge(pages, pages.map(doc => mark(doc, {
        '.intro': 'content', '.details': 'content', '.battery-offer': 'clutter', '.case-offer': 'clutter',
    })));
    const output = render(pages, rule);

    assert.deepEqual(rule.exclude, ['.bundle']);
    assert.ok(output.every(text => !/battery pack|carrying case/.test(text)));
});

test('greedy excludes favour larger targets and stop at the 25-selector limit', () => {
    const pages = pair(n => `<main class="product-page"><h2 class="intro">Introduction ${n}</h2>
        ${Array.from({ length: 26 }, (_, i) => `<p class="promo-${String.fromCharCode(97 + i)}">Block ${i} on page ${n} promotes ${'x'.repeat(i + 1)}.</p>`).join('')}
        <p class="details">Technical information for sensor ${n}.</p>
    </main>`);
    const labels = pages.map(doc => {
        const result = mark(doc, { '.intro': 'content', '.details': 'content' });
        for (const node of doc.querySelectorAll('[class^="promo-"]')) result.set(node, 'clutter');
        return result;
    });
    const { rule, notes, pages: scores } = judge(pages, labels);
    render(pages, rule);

    assert.equal(rule.exclude.length, 25);
    assert.equal(rule.exclude[0], '.promo-z');
    assert.deepEqual(scores[1].keptClutter, [pages[1].querySelector('.promo-a')]);
    assert.equal(notes.length, 2);
    assert.ok(notes.every(note => note.includes('25-exclude limit')));
});

test('ids and classes with digits are not used as selectors (page-builder and per-page names)', () => {
    const [doc] = pair(() => `<main id="main"><div id="ember6" class="pf-24_ promo-box"><p>x</p></div></main>`);
    const node = doc.querySelector('.promo-box');
    const selectors = selectorCandidates(node, doc);
    assert.ok(selectors.includes('.promo-box'));
    assert.ok(!selectors.some(s => /\d/.test(s)), selectors.join(' '));
});

test('an unlabelled page heading is kept as the title (forum case: posts labelled, heading block not)', () => {
    const pages = pair(n => `<div class="wrap"><div class="topic-title"><h1><a href="/t/${n}">Topic heading number ${'abcdef'[n]} about sailing</a></h1><a href="/c/blog">Blog</a></div>
        <div class="post-stream"><div class="post"><p>${'Long post text about sailing boats and autopilots. '.repeat(6)} page ${n}</p></div></div>
        <div class="more-topics"><a href="/x">Other topic</a><a href="/y">Another topic</a></div></div>`);
    const labels = pages.map(doc => mark(doc, { '.post': 'content', '.more-topics': 'clutter' }));
    const { rule, notes } = judge(pages, labels);
    const outputs = render(pages, rule);
    for (const [i, out] of outputs.entries()) assert.ok(out.includes('Topic heading number'), `page ${i + 1}: ${out.slice(0, 120)}`);
    assert.ok(notes.some(note => /no title label/.test(note)), notes.join(' | '));
    assert.ok(!outputs.some(out => out.includes('Other topic')));
});
