// Use-time clean-up of a rule's output (M16, 2026-12-12). A post-process of the HTML a saved
// rule produced: no network, no model, no reference labels. Each part can be switched off.
// Not wired into the extension yet; measured offline with scorer v2 first.
//
// Parts, applied in this order:
//   hidden       hidden copies: [hidden], aria-hidden="true" or inline display:none subtrees whose
//                text is empty or also visible elsewhere (carousel clones, responsive copies).
//   placeholders embed / consent placeholders ("This embedded content is from a site",
//                "Want to see this content?"): the smallest block around the notice.
//   widgets      elements whose whole text is shop or page widget phrases
//                (add to cart, wishlist, quantity, share, see all, tap to zoom ...).
//   forms        small input forms (search, location lookup, quantity) without a heading.
//   marked       class/id words: share, social, newsletter, consent, cookie, sponsor,
//                advert, related, recommend, nav, menu (breadcrumbs kept).
//   related      sections led by a heading such as "Related", "You may also like",
//                "Items we suggest", "More ... reviews", "Get inspired".
//   duplicates   an element whose text (>= 60 characters) equals an earlier element's text
//                (responsive copies, repeated captions). Code lines are never split.
//
// Guard, for every part: never remove the page's first h1, the first price-like text, or an
// element holding more than half of the output's text. Widgets, forms and marked also never
// remove an element whose text shows a price; marked never removes breadcrumbs.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.CleanupV1 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const VERSION = 'cleanup-v1-2026-12-12';
    const PARTS = Object.freeze(['hidden', 'placeholders', 'widgets', 'forms', 'marked', 'related', 'duplicates']);
    const norm = value => (value || '').normalize('NFKC').replace(/[​-‍⁠﻿]/g, '').replace(/\s+/g, ' ').trim();
    const textOf = node => norm(node.textContent);

    const PRICE = /(?:[$£€¥]\s?\d[\d,]*(?:\.\d{1,2})?|\b\d[\d,]*(?:\.\d{1,2})?\s?(?:USD|CAD|EUR|GBP|AUD)\b|\d[\d,]*(?:[.,]\d{2})?\s?€)/;

    const PLACEHOLDER = [
        /this embedded content is from a site/i,
        /want to see this content\??/i,
        /we ask for your permission before anything is loaded/i,
        /\b(?:click|tap) (?:here )?to (?:load|show|view) (?:the )?(?:video|content|map|embed|tweet|post)/i,
        /\byour browser does not support (?:the )?(?:video|audio|iframe|html5 video)/i,
        /\b(?:please )?(?:enable|turn on) javascript to (?:view|see|watch|load)/i,
        /\b(?:accept|allow) (?:all )?(?:cookies|consent)[^.]{0,40}\bto (?:view|see|watch|load)/i,
    ];

    // Phrases a page widget consists of. Stock status ("sold out", "in stock") is not here:
    // it can be part of the product facts.
    const WIDGET = new RegExp('(?:' + [
        'add(?:ed)? to (?:your )?(?:cart|bag|basket|trolley|wish ?list|favou?rites|compare|list)',
        'remove from (?:your )?(?:cart|bag|basket|wish ?list)',
        'nothing added', 'pre-?order(?: now)?', 'buy (?:it )?now', 'notify me(?: when (?:it\'?s )?(?:available|in stock))?',
        'wish ?list', 'compare', 'qty', 'quantity', '(?:de|in)crease(?: quantity)?',
        'share(?: this(?: page| article| post)?)?(?: on (?:facebook|twitter|x|linkedin|pinterest|reddit|whatsapp|email))?', 'tweet(?: on twitter)?', 'pin(?: it| on pinterest)', 'email', 'print',
        'see all(?: \\w+)?', 'view all', 'show (?:more|less|all)', 'load more', 'read more', 'discover more(?: features)?',
        'click to (?:expand|enlarge|zoom)', 'tap to (?:expand|enlarge|zoom)', 'zoom(?: in| out)?', 'play video', 'view larger(?: image)?',
        'previous', 'next', 'prev', 'close', 'menu', 'back to top', 'skip to (?:main )?content', 'toggle navigation',
        'write a review', 'ask a question', 'save for later', 'save', 'copy link', 'copied', 'loading\\.*',
    ].join('|') + ')', 'gi');
    const WIDGET_REST = /^[\s\d+\-−–×x:.,;()|/*#!?…&·•<>❮❯«»]*$/;

    const RELATED = new RegExp('^(?:' + [
        'related(?: \\w+){0,3}', 'you (?:may|might) also (?:like|enjoy|be interested)', 'we think you\'ll (?:like|love)', 'more like this',
        'items we suggest', '(?:may )?we (?:also )?suggest', 'recommended(?: for you| products| reading| articles| posts)?', 'recommendations',
        'customers (?:who|also)', 'people (?:also|who)', 'frequently bought together', 'explore more', 'discover more',
        'more from', 'more (?:\\w+ ){0,3}(?:reviews|stories|articles|posts|guides|recipes|products|news|videos)(?: and related content)?',
        'popular (?:posts|articles|products|stories|now)', 'trending(?: now)?', 'get inspired', 'inspired by', 'read next', 'up next',
        'what to read next', 'special offers?', 'sponsored(?: content)?', 'advertisement', 'follow us', 'share this',
    ].join('|') + ')\\b', 'i');

    function context(rootNode) {
        const doc = rootNode.ownerDocument || rootNode;
        const body = rootNode.body || (rootNode.nodeType === 9 ? rootNode.documentElement : rootNode);
        const h1 = body.querySelector('h1');
        let price = null;
        const walker = doc.createTreeWalker(body, 4);
        for (let t = walker.nextNode(); t; t = walker.nextNode()) if (PRICE.test(norm(t.nodeValue))) { price = t; break; }
        return { doc, body, h1, price, total: Math.max(1, textOf(body).length), removed: [] };
    }
    function guarded(node, ctx) {
        if (!node || !node.isConnected || node === ctx.body || !ctx.body.contains(node) || ['BODY', 'HTML', 'MAIN'].includes(node.tagName)) return true;
        if (ctx.h1 && (node === ctx.h1 || node.contains(ctx.h1))) return true;
        if (ctx.price && node.contains(ctx.price)) return true;
        return textOf(node).length > ctx.total / 2;
    }
    // Vocabulary-based parts (widgets, forms, marked) also keep anything showing a price:
    // shops put volume-price tables in cart forms and price labels in "promo" containers.
    const PRICED = new Set(['widgets', 'forms', 'marked']);
    function remove(node, part, ctx) {
        if (guarded(node, ctx) || (PRICED.has(part) && PRICE.test(textOf(node)))) return false;
        ctx.removed.push({ part, tag: node.tagName.toLowerCase(), chars: textOf(node).length, text: textOf(node).slice(0, 80) });
        node.remove();
        return true;
    }
    const elements = (ctx, selector) => [...ctx.body.querySelectorAll(selector || '*')];

    // Hidden content is not always clutter: CDC keeps its chart data tables in collapsed
    // sections and the reference counts them as content (eval-01). So only hidden copies are
    // removed: a hidden subtree whose text is empty or also appears in the visible output.
    const isHidden = node => {
        const style = (node.getAttribute('style') || '').replace(/\s+/g, '').toLowerCase();
        return node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true' || /display:none|visibility:hidden/.test(style);
    };
    function hidden(ctx) {
        const all = new Set(elements(ctx, '[hidden],[aria-hidden="true"],[style]').filter(isHidden));
        const outermost = node => { for (let up = node.parentElement; up; up = up.parentElement) if (all.has(up)) return false; return true; };
        const found = [...all].filter(outermost);
        if (!found.length) return;
        const clone = ctx.body.cloneNode(true), marks = new Set(found);
        const map = new Map(); // original -> clone, by parallel walk
        const walk = (a, b) => { map.set(a, b); for (let i = 0; i < a.children.length; i++) walk(a.children[i], b.children[i]); };
        walk(ctx.body, clone);
        for (const node of marks) map.get(node).remove();
        const visible = norm(clone.textContent).toLowerCase();
        for (const node of found) {
            const text = textOf(node).toLowerCase();
            if (!text || visible.includes(text)) remove(node, 'hidden', ctx);
        }
    }
    function placeholders(ctx) {
        for (const node of elements(ctx)) {
            if (!node.isConnected) continue;
            const text = textOf(node);
            if (!PLACEHOLDER.some(p => p.test(text)) || [...node.children].some(c => PLACEHOLDER.some(p => p.test(textOf(c))))) continue;
            let block = node;
            for (let up = node.parentElement; up && !guarded(up, ctx) && textOf(up).length <= 400; up = up.parentElement) {
                if ([...up.querySelectorAll('h1,h2,h3')].some(h => !block.contains(h))) break;
                block = up;
            }
            remove(block, 'placeholders', ctx);
        }
    }
    function pureWidget(node) {
        const text = textOf(node).toLowerCase();
        if (!text || text.length > 200) return false;
        const rest = text.replace(WIDGET, ' ');
        return rest !== text && WIDGET_REST.test(rest);
    }
    function widgets(ctx) {
        for (const node of elements(ctx)) {
            // Headings, table cells and definition lists are page structure: a widget word there
            // ("Compare", "Share" as a column) is kept, and so is any element holding one.
            const STRUCTURE = 'h1,h2,h3,h4,h5,h6,th,td,caption,dt,dd,pre,code';
            if (!node.isConnected || node.closest(STRUCTURE) || node.querySelector(STRUCTURE)) continue;
            if (pureWidget(node)) remove(node, 'widgets', ctx);
        }
    }
    function forms(ctx) {
        for (const form of elements(ctx, 'form')) {
            if (!form.isConnected || !form.querySelector('input:not([type=hidden]):not([type=submit]):not([type=button]),select,textarea')) continue;
            if (textOf(form).length <= 400 && !form.querySelector('h1,h2,h3')) remove(form, 'forms', ctx);
        }
    }
    // Class/id words of the clean-up's own, narrower than procedure-v3 clutterElement: "footer",
    // "sidebar", "banner", "widget" and aside elements matched content containers on the
    // evaluation pages (CDC chart data sit in "...body-footer-section"); "promo" labels prices
    // (Logitech "promotional-badge: Special Pricing").
    const MARKED_PREFIXES = ['related', 'recommend', 'sponsor', 'social', 'newsletter', 'subscri', 'cookie', 'consent', 'outbrain', 'taboola', 'advert'];
    const MARKED_WORDS = ['share', 'sharing', 'gdpr', 'popup', 'modal', 'ad', 'ads', 'nav', 'navbar', 'menu', 'submenu'];
    function markedWords(node) {
        return ((node.getAttribute('class') || '') + ' ' + (node.getAttribute('id') || ''))
            .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2')
            .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    }
    function marked(ctx) {
        // Breadcrumbs stay: their last item is often the page title, and some rule outputs keep
        // the title only there (eval-12 has no h1).
        for (const node of elements(ctx)) {
            if (!node.isConnected || node.querySelector('h1,main,article,[role="main"]') || node.matches('main,article,[role="main"]')) continue;
            const words = markedWords(node);
            if (words.some(w => w.startsWith('breadcrumb'))) continue;
            if (words.some(w => MARKED_WORDS.includes(w) || MARKED_PREFIXES.some(p => w.startsWith(p)))) remove(node, 'marked', ctx);
        }
    }
    function rank(heading) {
        const m = /^H([1-6])$/.exec(heading.tagName);
        return m ? Number(m[1]) : Number(heading.getAttribute('aria-level')) || 2;
    }
    function related(ctx) {
        for (const heading of elements(ctx, 'h1,h2,h3,h4,h5,h6,[role="heading"]')) {
            if (!heading.isConnected || heading === ctx.h1) continue;
            const title = textOf(heading);
            if (!title || title.length > 80 || !RELATED.test(title)) continue;
            let block = heading;
            for (let up = heading.parentElement; up && !guarded(up, ctx) && textOf(up).startsWith(title); up = up.parentElement) block = up;
            if (textOf(block) !== title) { remove(block, 'related', ctx); continue; }
            // Flat structure: the heading stands alone; take the siblings up to the next heading
            // of the same or a higher rank.
            const level = rank(heading), run = [block];
            for (let next = block.nextElementSibling; next; next = next.nextElementSibling) {
                const heads = next.matches('h1,h2,h3,h4,h5,h6,[role="heading"]') ? [next] : [...next.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')];
                if (heads.some(h => rank(h) <= level) || guarded(next, ctx)) break;
                run.push(next);
            }
            if (run.reduce((sum, node) => sum + textOf(node).length, 0) > ctx.total / 2) continue;
            for (const node of run) remove(node, 'related', ctx);
        }
    }
    function duplicates(ctx) {
        const seen = new Map();
        for (const node of elements(ctx)) {
            if (!node.isConnected || (node.parentElement && node.parentElement.closest('pre,code'))) continue;
            const text = textOf(node);
            if (text.length < 60) continue;
            const first = seen.get(text);
            if (!first || !first.isConnected) { seen.set(text, node); continue; }
            if (first.contains(node) || node.contains(first)) continue;
            remove(node, 'duplicates', ctx);
        }
    }
    const RUN = { hidden, placeholders, widgets, forms, marked, related, duplicates };

    // cleanup(documentOrElement, { parts: [...] }) -> { version, removed: [{part, tag, chars, text}] }
    // Edits the DOM in place.
    function cleanup(rootNode, options) {
        const wanted = options && options.parts ? new Set(options.parts) : new Set(PARTS);
        for (const part of wanted) if (!PARTS.includes(part)) throw Error('unknown-cleanup-part:' + part);
        const ctx = context(rootNode);
        for (const part of PARTS) if (wanted.has(part)) RUN[part](ctx);
        return { version: VERSION, removed: ctx.removed };
    }
    return { VERSION, PARTS, PLACEHOLDER, WIDGET, RELATED, cleanup, pureWidget };
});
