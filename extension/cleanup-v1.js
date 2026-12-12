// Use-time clean-up of a rule's output (M16, 2026-12-12). A post-process of the HTML a saved
// rule produced: no network, no model, no reference labels. Each part can be switched off.
// Not wired into the extension yet; measured offline with scorer v2 first.
//
// Parts, applied in this order:
//   hidden       hidden copies: [hidden], aria-hidden="true" or inline display:none subtrees whose
//                text is empty or (>= 20 characters) also visible elsewhere (carousel clones,
//                responsive copies). Other hidden content stays (CDC collapsed data tables).
//   placeholders embed / consent notices ("This embedded content is from a site", "Want to see
//                this content?"), with wrappers that add no other text.
//   widgets      elements whose whole text is widget phrases: shop phrases anywhere (add to cart,
//                notify me, pre-order); generic words (share, next, quantity, see all) and numbers
//                only in or around a control (link, button, label, select).
//   marked       class/id words: share, newsletter, consent, sponsor, advert, related, recommend,
//                popup, modal, ad, nav, menu. Headings, tab lists and breadcrumbs stay.
//   related      sections led by a heading that is wholly a recommendation phrase ("Related
//                articles", "You may also like", "Items we suggest", "More pan reviews"), up to
//                the next heading of the same or a higher rank.
//   duplicates   an element whose text (>= 60 characters) equals an earlier visible element's
//                text (responsive copies, repeated code variants). Headings, quotations, tables
//                and code lines are never removed as copies.
// A "forms" part (small input forms) was tried and dropped on 2026-12-12: it changed no verdict on
// 240 pages and can delete readable checklists.
//
// Guard, for every part: never remove the page's first h1 or anything inside it, the first
// price, or an element holding more than half of the output's text. Widgets and marked also
// never remove an element whose text (or its short parent's) shows a price.
(function (root, factory) {
    const api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.CleanupV1 = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const VERSION = 'cleanup-v1-2026-12-12d';
    const PARTS = Object.freeze(['hidden', 'placeholders', 'widgets', 'marked', 'related', 'duplicates']);
    const norm = value => (value || '').normalize('NFKC').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
    const textOf = node => norm(node.textContent);
    const HEADINGS = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
    const CONTROLS = 'a,button,[role="button"],[role="link"],input,select,label,summary';

    const PRICE = /(?:(?:[$£€¥₹₩₽]|R\$)\s?\d[\d,.\s]*\d|(?:[$£€¥₹₩₽]|R\$)\s?\d|\b\d[\d,]*(?:[.,]\d{1,2})?\s?(?:USD|CAD|EUR|GBP|AUD|INR|JPY|CHF|kr|zł|€)(?![a-z]))/i;

    const PLACEHOLDER = [
        /this embedded content is from a site/i,
        /want to see this content\??/i,
        /we ask for your permission before anything is loaded/i,
        /\b(?:click|tap) (?:here )?to (?:load|show|view) (?:the )?(?:video|content|map|embed|tweet|post)/i,
        /\byour browser does not support (?:the )?(?:video|audio|iframe|html5 video)/i,
        /\b(?:please )?(?:enable|turn on) javascript to (?:view|see|watch|load)/i,
        /\b(?:accept|allow) (?:all )?(?:cookies|consent)[^.]{0,40}\bto (?:view|see|watch|load)/i,
    ];
    const NOTICE_WORDS = /\b(?:permission|cookies?|consent|privacy|third[- ]party|load|allow|accept|manage|settings|preferences)\b/i;

    // Widget phrases. Stock status ("sold out", "in stock") is not here: it can be a product fact.
    const edge = list => new RegExp('(?<![\\p{L}\\p{N}])(?:' + list.join('|') + ')(?![\\p{L}\\p{N}])', 'giu');
    const STRONG = edge([
        'add(?:ed)? to (?:your )?(?:cart|bag|basket|trolley|wish ?list|favou?rites|compare)',
        'remove from (?:your )?(?:cart|bag|basket|wish ?list)', 'nothing added', 'pre-?order(?: now)?', 'buy (?:it )?now',
        'notify me(?: when (?:it\'?s )?(?:available|in stock))?',
        'share (?:this(?: page| article| post)?:? ?)?on (?:facebook|twitter|x|linkedin|pinterest|reddit|whatsapp|email)', 'share this(?: page| article| post)?',
        'tweet on twitter', 'pin on pinterest', 'see all 3d', 'discover more features', 'click to (?:expand|enlarge|zoom)', 'tap to (?:expand|enlarge|zoom)',
        'play video', 'view larger image', 'back to top', 'skip to (?:main )?content', 'toggle navigation', 'write a review', 'ask a question',
        'save for later', 'copy link',
    ]);
    const WEAK = edge([
        'wish ?list', 'compare', 'qty', 'quantity', '(?:de|in)crease(?: quantity)?', 'share', 'tweet', 'pin it', 'email', 'print',
        'see all', 'view all', 'show (?:more|less|all)', 'load more', 'read more', 'discover more', 'zoom(?: in| out)?',
        'previous', 'next', 'prev', 'close', 'menu', 'save', 'copied', 'loading(?:\\.{3}|…)?',
    ]);
    const WIDGET_REST = /^[\s+\-−–×:.,;()|/*#!?…&·•<>❮❯«»]*$/;
    const WIDGET_REST_DIGITS = /^[\s\d+\-−–×x:.,;()|/*#!?…&·•<>❮❯«»]*$/;

    // A heading that is wholly a recommendation phrase (optionally with a count or punctuation).
    const RELATED = new RegExp('^(?:' + [
        'related(?: (?:articles|posts|stories|products|content|guides|reading|links|items|videos|recipes|topics|searches|news))?',
        'you (?:may|might) also (?:like|enjoy|be interested in)(?: these)?', 'we think you\'ll (?:like|love)(?: these)?', 'more like this',
        'items we suggest', '(?:may )?we (?:also )?suggest', 'recommended(?: for you| products| reading| articles| posts| stories| videos)?',
        'recommendations(?: for you)?', 'customers (?:who (?:bought|viewed) this(?: item)? also (?:bought|viewed)|also (?:bought|viewed))',
        'people also (?:bought|viewed|read)', 'frequently bought together', 'more from(?: [\\w\'’]+){1,4}',
        'more (?:[\\w\'’]+ ){0,3}(?:reviews|stories|articles|posts|guides|recipes|products|news|videos)(?: and related content)?',
        'popular (?:posts|articles|products|stories|now)', 'trending(?: now| stories| articles)?', 'get inspired',
        'inspired by your (?:shopping trends|browsing history)', 'read next', 'up next', 'what to read next', 'special offers?',
        'sponsored(?: content| links)?', 'advertisement', 'follow us(?: on \\w+)?', 'share this(?: article| page| post)?',
    ].join('|') + ')[\\s:.!?…]*(?:\\(\\d+\\))?$', 'i');

    const isHidden = node => {
        const style = (node.getAttribute('style') || '').replace(/\s+/g, '').toLowerCase();
        return node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true' || /display:none|visibility:hidden/.test(style);
    };
    const insideHidden = node => { for (let up = node; up && up.nodeType === 1; up = up.parentElement) if (isHidden(up)) return true; return false; };

    function context(rootNode) {
        const doc = rootNode.ownerDocument || rootNode;
        const body = rootNode.body || (rootNode.nodeType === 9 ? rootNode.documentElement : rootNode);
        const h1 = body.querySelector('h1');
        // The first price: the smallest short element (<= 60 characters, up to two levels above a
        // text node) whose text shows a price, so "$" and "19.99" in sibling spans count.
        let price = null;
        const walker = doc.createTreeWalker(body, 4);
        for (let t = walker.nextNode(); t && !price; t = walker.nextNode()) {
            if (!/\d/.test(t.nodeValue)) continue;
            // The price must come from this text node: its text lies inside the match ("19.99" in
            // "$ 19.99") or holds it ("Price: $12.50"). Otherwise a title with a digit ("Distance
            // Sensor 1") would climb to a short block that also holds the price and the cart
            // button, and that whole block would be protected (found by the 16b preview test).
            const own = norm(t.nodeValue);
            for (let up = t.parentElement, i = 0; up && up !== body && i < 3; up = up.parentElement, i++) {
                const text = textOf(up);
                if (text.length > 60) break;
                const match = text.match(PRICE);
                if (match && (match[0].includes(own) || own.includes(norm(match[0])))) { price = up; break; }
            }
        }
        return { doc, body, h1, price, total: Math.max(1, textOf(body).length), removed: [], nodes: [] };
    }
    function guarded(node, ctx) {
        if (!node || !node.isConnected || node === ctx.body || !ctx.body.contains(node) || ['BODY', 'HTML', 'MAIN'].includes(node.tagName)) return true;
        if (ctx.h1 && (node.contains(ctx.h1) || ctx.h1.contains(node))) return true;
        if (ctx.price && (node.contains(ctx.price) || ctx.price.contains(node))) return true;
        return textOf(node).length > ctx.total / 2;
    }
    // Vocabulary-based parts also keep anything showing a price, or part of one: shops put price
    // labels in "promo" containers and split currency and amount over sibling spans.
    const PRICED = new Set(['widgets', 'marked']);
    function showsPrice(node) {
        if (PRICE.test(textOf(node))) return true;
        const parent = node.parentElement, text = parent ? textOf(parent) : '';
        return text.length <= 60 && PRICE.test(text);
    }
    function remove(node, part, ctx) {
        if (guarded(node, ctx) || (PRICED.has(part) && showsPrice(node))) return false;
        ctx.removed.push({ part, tag: node.tagName.toLowerCase(), chars: textOf(node).length, text: textOf(node).slice(0, 80) });
        ctx.nodes.push(node);
        node.remove();
        return true;
    }
    const elements = (ctx, selector) => [...ctx.body.querySelectorAll(selector || '*')];

    function hidden(ctx) {
        const all = new Set(elements(ctx, '[hidden],[aria-hidden="true"],[style]').filter(isHidden));
        const outermost = node => { for (let up = node.parentElement; up; up = up.parentElement) if (all.has(up)) return false; return true; };
        const found = [...all].filter(outermost);
        if (!found.length) return;
        const clone = ctx.body.cloneNode(true);
        const map = new Map(); // original -> clone, by parallel walk
        const walk = (a, b) => { map.set(a, b); for (let i = 0; i < a.children.length; i++) walk(a.children[i], b.children[i]); };
        walk(ctx.body, clone);
        for (const node of found) map.get(node).remove();
        const visible = norm(clone.textContent).toLowerCase();
        for (const node of found) {
            // A copy must be long enough to be a copy: tiny hidden pieces ("=", "1" in MathML
            // fallbacks, eval-11) always occur somewhere in the visible text.
            const text = textOf(node).toLowerCase();
            if (!text || (text.length >= 20 && visible.includes(text))) remove(node, 'hidden', ctx);
        }
    }
    function textOutside(up, block) {
        let out = '';
        const walker = up.ownerDocument.createTreeWalker(up, 4);
        for (let t = walker.nextNode(); t; t = walker.nextNode()) if (!block.contains(t)) out += ' ' + t.nodeValue;
        return norm(out);
    }
    function placeholders(ctx) {
        const isNotice = text => PLACEHOLDER.some(p => p.test(text));
        for (const node of elements(ctx)) {
            if (!node.isConnected || node.closest('pre,code,blockquote,q')) continue;
            if (!isNotice(textOf(node)) || [...node.children].some(c => isNotice(textOf(c)))) continue;
            // Climb only through wrappers that add nothing but more of the notice: short text, another
            // notice sentence, or consent words (Allow, Manage settings). Never across a heading or
            // into prose such as a recipe step next to "Click to load the video".
            let block = node;
            for (let up = node.parentElement; up && !guarded(up, ctx) && !up.matches('pre,code,blockquote,q'); up = up.parentElement) {
                if ([...up.querySelectorAll('h1,h2,h3')].some(h => !block.contains(h))) break;
                const extra = textOutside(up, block);
                if (!(extra.length <= 40 && !/[.!?]\s/.test(extra) || isNotice(extra) || (extra.length <= 300 && NOTICE_WORDS.test(extra) && extra.split(/[.!?]/).every(s => !s.trim() || NOTICE_WORDS.test(s))))) break;
                block = up;
            }
            remove(block, 'placeholders', ctx);
        }
    }
    function pureWidget(node) {
        const text = textOf(node).toLowerCase();
        if (!text || text.length > 200) return false;
        const strong = text.replace(STRONG, ' ');
        const rest = strong.replace(WEAK, ' ');
        if (rest === text) return false;
        const control = node.matches(CONTROLS) || !!node.querySelector(CONTROLS) || !!node.closest('button,label,[role="button"],form');
        // Generic words and numbers only count around a control: "Quantity 12" in a list of order
        // details and "Save" as a word in prose stay.
        if (rest !== strong || /\d/.test(rest)) return control && WIDGET_REST_DIGITS.test(rest);
        return WIDGET_REST.test(rest);
    }
    function widgets(ctx) {
        // Headings, table cells and definition lists are page structure: a widget word there
        // ("Compare", "Share" as a column) is kept, and so is any element holding one.
        const STRUCTURE = 'h1,h2,h3,h4,h5,h6,th,td,caption,dt,dd,pre,code';
        for (const node of elements(ctx)) {
            if (!node.isConnected || node.closest(STRUCTURE) || node.querySelector(STRUCTURE)) continue;
            if (pureWidget(node)) remove(node, 'widgets', ctx);
        }
    }
    // Class/id words of the clean-up's own, narrower than procedure-v3 clutterElement: "footer",
    // "sidebar", "banner", "widget" and aside elements matched content containers on the
    // evaluation pages (CDC chart data sit in "...body-footer-section"); "promo" labels prices
    // (Logitech "promotional-badge: Special Pricing"); "cookie", "social" and "subscri" name
    // content too (cookie-recipe, social-history, subscription plans).
    const MARKED_PREFIXES = ['related', 'recommend', 'sponsor', 'newsletter', 'consent', 'outbrain', 'taboola', 'advert'];
    const MARKED_WORDS = ['share', 'sharing', 'gdpr', 'popup', 'modal', 'ad', 'ads', 'nav', 'navbar', 'menu', 'submenu'];
    function markedWords(node) {
        return ((node.getAttribute('class') || '') + ' ' + (node.getAttribute('id') || ''))
            .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z0-9])([A-Z])/g, '$1 $2')
            .toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    }
    function marked(ctx) {
        for (const node of elements(ctx)) {
            // Headings stay, and so does anything holding a main heading: NASA FAQ questions are
            // h2 elements with ids like "hds-sidebar-nav-9" (eval-20).
            if (!node.isConnected || node.matches('h1,h2,h3,h4,h5,h6,main,article,[role="main"]') || node.querySelector('h1,h2,h3,main,article,[role="main"]')) continue;
            const words = markedWords(node);
            // Breadcrumbs stay: their last item is often the page title, and some rule outputs keep
            // the title only there (eval-12 has no h1). Tab lists name the panels below them
            // (weather.gov "Rip Current Statement", eval-38).
            if (words.some(w => w.startsWith('breadcrumb') || w === 'tab' || w === 'tabs') || node.matches('[role="tablist"],[role="tab"]')) continue;
            if (words.some(w => MARKED_WORDS.includes(w) || MARKED_PREFIXES.some(p => w.startsWith(p)))) remove(node, 'marked', ctx);
        }
    }
    function rank(heading) {
        const m = /^H([1-6])$/.exec(heading.tagName);
        return m ? Number(m[1]) : Number(heading.getAttribute('aria-level')) || 2;
    }
    // A heading whose whole text is a link is a card title (a suggested product or article), not
    // the start of a new section (Logitech "Items we suggest" cards are h2 > a, eval-25).
    // BBC cards wrap the heading in the link instead (a > h4, eval-12).
    const cardTitle = h => { if (h.closest('a[href]')) return true; const a = h.querySelector('a[href]'); return !!a && textOf(a) === textOf(h); };
    function related(ctx) {
        for (const heading of elements(ctx, HEADINGS)) {
            if (!heading.isConnected || heading === ctx.h1) continue;
            const title = textOf(heading);
            if (!title || title.length > 80 || !RELATED.test(title)) continue;
            const level = rank(heading);
            const otherHeading = node => [...node.querySelectorAll(HEADINGS)].some(h => h !== heading && !heading.contains(h) && rank(h) <= level && !cardTitle(h));
            let block = heading;
            for (let up = heading.parentElement; up && !guarded(up, ctx) && textOf(up).startsWith(title) && !otherHeading(up); up = up.parentElement) block = up;
            if (textOf(block) !== title) { remove(block, 'related', ctx); continue; }
            // Flat structure: the heading stands alone; take the siblings up to the next heading
            // of the same or a higher rank.
            const run = [block];
            for (let next = block.nextElementSibling; next; next = next.nextElementSibling) {
                const heads = next.matches(HEADINGS) ? [next] : [...next.querySelectorAll(HEADINGS)];
                if (heads.some(h => rank(h) <= level && !cardTitle(h)) || guarded(next, ctx)) break;
                run.push(next);
            }
            if (run.reduce((sum, node) => sum + textOf(node).length, 0) > ctx.total / 2) continue;
            for (const node of run) remove(node, 'related', ctx);
        }
    }
    function duplicates(ctx) {
        const seen = new Map();
        const KEEP = 'h1,h2,h3,h4,h5,h6,blockquote,q,table,thead,tbody,tfoot,tr,th,td,caption,colgroup';
        const INLINE = 'a,abbr,b,cite,em,i,mark,small,span,strong,sub,sup,time,u';
        for (const node of elements(ctx)) {
            // Never split code; never remove a heading (an in-page list of questions repeats the
            // headings, eval-20), a quotation (forum replies quote earlier posts, eval-28) or a table
            // part (two data tables share a header row, CDC eval-01), nor anything holding one.
            // Hidden elements are neither kept copies nor removed here (the hidden part decides).
            if (!node.isConnected || (node.parentElement && node.parentElement.closest('pre,code'))) continue;
            if (node.matches(KEEP) || node.closest('blockquote,q,table') || node.querySelector(KEEP) || insideHidden(node)) continue;
            const text = textOf(node);
            if (text.length < 60) continue;
            // An inline element inside running text is part of a sentence, not a copy of a block: a
            // forum post's "Have your say here: <a>title</a>" repeats a link title listed earlier
            // (eval-28-p4); removing it would cut the sentence.
            if (node.matches(INLINE) && node.parentElement && textOf(node.parentElement).length > text.length) continue;
            const first = seen.get(text);
            if (!first || !first.isConnected) { seen.set(text, node); continue; }
            if (first.contains(node) || node.contains(first)) continue;
            remove(node, 'duplicates', ctx);
        }
    }
    const RUN = { hidden, placeholders, widgets, marked, related, duplicates };

    // cleanup(documentOrElement, { parts: [...] }) -> { version, removed: [{part, tag, chars, text}] }
    // Edits the DOM in place.
    function cleanup(rootNode, options) {
        const wanted = options && options.parts ? new Set(options.parts) : new Set(PARTS);
        for (const part of wanted) if (!PARTS.includes(part)) throw Error('unknown-cleanup-part:' + part);
        const ctx = context(rootNode);
        for (const part of PARTS) if (wanted.has(part)) RUN[part](ctx);
        return { version: VERSION, removed: ctx.removed };
    }
    // flag(documentOrElement, { parts }) -> [{ part, tag, chars, text, fullText, node }]: what cleanup
    // would remove, WITHOUT changing the given DOM. It runs on a copy in a fresh document (the parts
    // skip disconnected nodes, so a detached preview element cannot be cleaned in place) and maps
    // each removed copy back to the given node. Used to show the rule-writing agent candidate
    // clutter in its own output (milestone 16b): the agent decides, the flags only inform.
    function flag(rootNode, options) {
        const doc = rootNode.ownerDocument || rootNode;
        const root = rootNode.body || (rootNode.nodeType === 9 ? rootNode.documentElement : rootNode);
        const scratch = doc.implementation.createHTMLDocument('');
        const copy = scratch.importNode(root, true);
        const back = new Map();
        const walk = (a, b) => { back.set(a, b); for (let i = 0; i < a.children.length; i++) walk(a.children[i], b.children[i]); };
        walk(copy, root);
        if (root.tagName === 'BODY') { while (copy.firstChild) scratch.body.appendChild(copy.firstChild); back.set(scratch.body, root); }
        else scratch.body.appendChild(copy);
        const wanted = options && options.parts ? new Set(options.parts) : new Set(PARTS);
        for (const part of wanted) if (!PARTS.includes(part)) throw Error('unknown-cleanup-part:' + part);
        const ctx = context(scratch);
        for (const part of PARTS) if (wanted.has(part)) RUN[part](ctx);
        return ctx.removed.map((entry, i) => ({ ...entry, fullText: textOf(ctx.nodes[i]), node: back.get(ctx.nodes[i]) || null }));
    }
    return { VERSION, PARTS, PLACEHOLDER, RELATED, PRICE, cleanup, flag, pureWidget };
});
