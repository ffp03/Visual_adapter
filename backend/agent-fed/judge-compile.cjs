'use strict';

const v3 = require('../../extension/procedure-v3.js');

const LANDMARKS = new Set(['main', 'article', 'aside', 'nav', 'header']);
const PROTECTED = new Set(['content', 'title', 'price']);
const VARIANTS = [[], ['title'], ['title', 'price'], ['price']];
const STATE = /^(?:is-|has-|js-|(?:active|open|show|selected|hidden|visible|current|expanded|collapsed|disabled|enabled|focused|hovered|checked|loading)$)/i;
const SIMPLE_IDENTIFIER = /^-?[_a-z][\w-]*$/i;
const MAX_EXCLUDES = 25;
const MIN_CLUTTER_CHARS = 20;

function stableToken(value) {
    return value && !/\d{3}|\0/.test(value)
        && !/(?:^|[^a-z0-9])[a-f\d]{6,}(?=$|[^a-z0-9])/i.test(value)
        && !/(?:^|[-_])(?:css|sc|jsx)-[a-z\d]{6,}(?=$|[-_])/i.test(value);
}

// Ids and classes with any digit are usually generated per page or per build (PageFly .pf-24_,
// Parsoid #mwC7A, Ember #ember6, #post_6): the same name can hold other content on unseen pages.
function nameToken(value) {
    return stableToken(value) && !/\d/.test(value);
}

function cssId(value) {
    return '#' + value.replace(/^-?\d|^-?$|[^\w-]/g, part =>
        [...part].map(c => `\\${c.codePointAt(0).toString(16)} `).join(''));
}

function cssString(value) {
    return '"' + value.replace(/["\\]/g, '\\$&')
        .replace(/[\x00-\x1f\x7f]/g, c => `\\${c.charCodeAt(0).toString(16)} `) + '"';
}

function baseCandidates(element) {
    const tag = element.localName;
    if (!/^[a-z][\w-]*$/i.test(tag)) return [];

    const selectors = [];
    if (tag.includes('-') && stableToken(tag)) selectors.push(tag);
    const id = element.id;
    if (id.length <= 40 && !/\s/.test(id) && nameToken(id)) selectors.push(cssId(id));

    const classes = [...element.classList].filter(value => nameToken(value) && !STATE.test(value)).map(value =>
        SIMPLE_IDENTIFIER.test(value) ? `.${value}` : `[class~=${cssString(value)}]`);
    for (const part of classes) {
        selectors.push(tag + part);
        if (part.startsWith('.')) selectors.push(part);
    }
    for (const [i, first] of classes.entries()) {
        for (const second of classes.slice(i + 1)) selectors.push(tag + first + second);
    }
    for (const attribute of ['role', 'itemprop']) {
        const value = element.getAttribute(attribute);
        if (stableToken(value)) selectors.push(`${tag}[${attribute}=${cssString(value)}]`);
    }
    if (LANDMARKS.has(tag)) selectors.push(tag);
    return selectors;
}

function selectorLookup(doc) {
    const cache = new Map();
    return selector => {
        if (!cache.has(selector)) {
            cache.set(selector, v3.validSelector(selector, doc) ? [...doc.querySelectorAll(selector)] : []);
        }
        return cache.get(selector);
    };
}

function* candidatesFor(element, lookup, needsScope) {
    const direct = baseCandidates(element).filter(selector => lookup(selector).includes(element));
    for (const selector of direct) yield { selector, base: selector };

    const narrow = direct.filter(needsScope);
    let ancestor = element.parentElement;
    for (let depth = 0; narrow.length && ancestor && depth < 3; depth++, ancestor = ancestor.parentElement) {
        for (const prefix of baseCandidates(ancestor)) {
            for (const base of narrow) {
                const selector = `${prefix} ${base}`;
                if (lookup(selector).includes(element)) yield { selector, base };
            }
        }
    }
}

function selectorCandidates(element, doc) {
    const lookup = selectorLookup(doc);
    const candidates = candidatesFor(element, lookup, selector => lookup(selector).length > 1);
    return [...new Set(Array.from(candidates, ({ selector }) => selector))];
}

function pageContext(doc, labels) {
    // v3.text drops script/style/footer noise and form controls, as the rendered output is measured.
    const entries = Array.from(labels, ([element, role]) => ({ element, role, text: v3.text(element) }));
    return {
        doc,
        protected: entries.filter(({ role }) => PROTECTED.has(role)),
        clutter: entries.filter(({ role }) => role === 'clutter'),
        lookup: selectorLookup(doc),
        // The renderer's matches filter out source nodes under noise, including top-level navigation.
        // Compiled rules carry no selectorView, so they render under the reader view (Q18 B, 2026-12-20;
        // this block-judging arm is inactive since 2026-12-13 and was not moved to the full view).
        renderable: new Set(v3.readerMatches(doc, '*')),
    };
}

function lowestCommonAncestor(elements) {
    let ancestor = elements[0];
    while (ancestor && !elements.every(element => ancestor.contains(element))) ancestor = ancestor.parentElement;
    return ancestor;
}

function uniqueMatches(contexts, selector) {
    const nodes = [];
    for (const page of contexts) {
        const matches = page.lookup(selector);
        if (matches.length !== 1 || !page.renderable.has(matches[0])) return null;
        nodes.push(matches[0]);
    }
    return nodes;
}

function ancestorDistance(element, ancestor) {
    let distance = 0;
    for (let node = element; node !== ancestor; node = node.parentElement) distance++;
    return distance;
}

function regionOptions(contexts, lcas) {
    const tried = new Set();
    const options = [];
    const canNarrow = selector => {
        const counts = contexts.map(page => page.lookup(selector).length);
        return counts.every(count => count > 0) && counts.some(count => count > 1);
    };
    for (const [index, page] of contexts.entries()) {
        for (let node = lcas[index]; node && page.doc.body.contains(node); node = node.parentElement) {
            for (const { selector } of candidatesFor(node, page.lookup, canNarrow)) {
                if (tried.has(selector)) continue;
                tried.add(selector);
                const nodes = uniqueMatches(contexts, selector);
                if (!nodes || nodes.some((match, i) =>
                    !contexts[i].doc.body.contains(match) || (lcas[i] && !match.contains(lcas[i])))) continue;

                const distance = lcas.reduce((sum, lca, i) => sum + (lca ? ancestorDistance(lca, nodes[i]) : 0), 0);
                const chars = nodes.reduce((sum, match) => sum + v3.norm(match.textContent).length, 0);
                options.push({ selector, nodes, distance, chars, identity: v3.identityAnchor(selector) });
            }
        }
    }
    options.sort((a, b) => a.distance - b.distance || a.chars - b.chars || b.identity - a.identity);
    // Selectors with identical matches have the same overlap constraints.
    const distinct = [];
    for (const option of options) {
        if (!distinct.some(other => option.nodes.every((node, i) => node === other.nodes[i]))) distinct.push(option);
    }
    return distinct;
}

const overlaps = (a, b) => a.contains(b) || b.contains(a);

function selectRegions(groups, selected = []) {
    if (selected.length === groups.length) return selected;
    const { role, options } = groups[selected.length];
    for (const option of options) {
        if (selected.some(other => option.nodes.some((node, i) => overlaps(node, other.nodes[i])))) continue;
        const result = selectRegions(groups, [...selected, { role, ...option }]);
        if (result) return result;
    }
    return null;
}

function fallbackAnchor(contexts) {
    const first = contexts[0];
    const tested = new Set();
    const qualifies = selector => {
        if (tested.has(selector) || !v3.identityAnchor(selector)) return false;
        tested.add(selector);
        return !!uniqueMatches(contexts, selector);
    };
    for (const element of first.renderable) {
        const selector = baseCandidates(element).find(qualifies);
        if (selector) return selector;
    }
    for (const element of first.renderable) {
        for (const { selector } of candidatesFor(element, first.lookup, () => true)) {
            if (qualifies(selector)) return selector;
        }
    }
    return null;
}

function chooseExcludes(contexts, regions, notes) {
    const targets = [];
    const forbids = contexts.map((page, i) => node => regions.some(region => node.contains(region.nodes[i]))
        || page.protected.some(({ element }) => overlaps(node, element)));
    for (const [index, page] of contexts.entries()) {
        for (const { element, text } of page.clutter) {
            const region = regions.find(candidate => candidate.nodes[index].contains(element));
            if (region && text.length && page.renderable.has(element)) {
                targets.push({ element, chars: text.length, index, boundary: region.nodes[index] });
            }
        }
    }

    const safety = new Map();
    const safe = selector => {
        if (!safety.has(selector)) {
            safety.set(selector, contexts.every((page, i) => !page.lookup(selector).some(forbids[i])));
        }
        return safety.get(selector);
    };
    const candidates = new Map();
    for (const { element, index, boundary } of targets) {
        const { lookup } = contexts[index];
        for (let node = element; node !== boundary && !forbids[index](node); node = node.parentElement) {
            for (const { selector, base } of candidatesFor(node, lookup, selector => !safe(selector))) {
                if (candidates.has(selector) || !safe(selector)) continue;
                const covered = targets.filter(target => contexts[target.index].lookup(selector)
                    .some(match => match.contains(target.element)));
                const pageCount = new Set(covered.map(target => target.index)).size;
                const preference = base.startsWith('#') ? 2 : /^[\w-]*(?:\.|\[class~=)/.test(base) ? 0 : 1;
                candidates.set(selector, { selector, covered, pageCount, preference });
            }
        }
    }

    const ranked = [...candidates.values()].sort((a, b) => b.pageCount - a.pageCount
        || a.selector.length - b.selector.length || a.preference - b.preference);
    const uncovered = new Set(targets);
    const exclude = [];
    while (uncovered.size && exclude.length < MAX_EXCLUDES) {
        let best;
        let bestChars = 0;
        for (const candidate of ranked) {
            const chars = candidate.covered.reduce((sum, target) => sum + (uncovered.has(target) ? target.chars : 0), 0);
            if (chars > bestChars) {
                best = candidate;
                bestChars = chars;
            }
        }
        if (!best) break;
        exclude.push(best.selector);
        for (const target of best.covered) uncovered.delete(target);
    }

    const coverable = new Set(ranked.flatMap(candidate => candidate.covered));
    for (const index of new Set([...uncovered].map(target => target.index))) {
        const remaining = [...uncovered].filter(target => target.index === index);
        const unsafe = remaining.filter(target => !coverable.has(target)).length;
        const capped = remaining.length - unsafe;
        if (unsafe) notes.push(`Page ${index + 1}: No safe selector covers ${unsafe} clutter block(s).`);
        if (capped) notes.push(`Page ${index + 1}: ${capped} clutter block(s) exceed the ${MAX_EXCLUDES}-exclude limit.`);
    }
    return exclude;
}

function measure(page, output = '') {
    const lostProtected = page.protected.filter(({ text }) => !output.includes(text)).map(({ element }) => element);
    const kept = page.clutter.filter(({ text }) => text.length >= MIN_CLUTTER_CHARS && output.includes(text));
    return {
        lostProtected,
        keptClutter: kept.map(({ element }) => element),
        keptClutterChars: kept.reduce((sum, { text }) => sum + text.length, 0),
        outputChars: output.length,
    };
}

// The reader needs the page heading. When the agent labelled no title on a page, the page's
// first renderable h1 with text is protected as the title (forum topic titles were lost when the
// agent ran out of turns before labelling the heading block).
function withHeading(doc, map, autoNotes, page) {
    if ([...map.values()].includes('title')) return map;
    const renderable = new Set(v3.readerMatches(doc, '*'));
    const h1 = [...doc.querySelectorAll('h1')].find(node => renderable.has(node) && v3.text(node).trim());
    if (!h1) return map;
    autoNotes.push(`Page ${page}: no title label; the page heading (h1) is kept as the title.`);
    return new Map([...map, [h1, 'title']]);
}

function compile({ pages, labels, hostname, model, createdAt }) {
    const autoNotes = [];
    labels = labels.map((map, i) => withHeading(pages[i], map, autoNotes, i + 1));
    const contexts = pages.map((doc, i) => pageContext(doc, labels[i]));
    const roles = new Set(contexts.flatMap(page => page.protected.map(({ role }) => role)));
    const invalid = new Set();
    const candidates = [];
    let otherAnchor;

    for (const split of VARIANTS) {
        if (roles.size <= split.length || !split.every(role => roles.has(role))) continue;
        const groups = [...split, 'body'].map(role => {
            const lcas = contexts.map(page => lowestCommonAncestor(page.protected
                .filter(block => role === 'body' ? !split.includes(block.role) : block.role === role)
                .map(({ element }) => element)));
            return { role, options: regionOptions(contexts, lcas) };
        });
        const variant = groups.map(({ role }) => role).join(' + ');
        const missing = groups.find(group => !group.options.length);
        if (missing) {
            invalid.add(`No shared ${missing.role} region selector for ${variant}.`);
            continue;
        }
        const regions = selectRegions(groups);
        if (!regions) {
            invalid.add(`Regions overlap for ${variant}.`);
            continue;
        }

        const body = regions.find(region => region.role === 'body');
        let anchor = body.identity ? body.selector : regions.find(region => region.identity)?.selector;
        if (!anchor) {
            if (otherAnchor === undefined) otherAnchor = fallbackAnchor(contexts);
            anchor = otherAnchor;
        }
        if (!anchor) {
            invalid.add('No shared identity anchor.');
            continue;
        }

        // Title leads even when its original node follows the other regions.
        const { DOCUMENT_POSITION_FOLLOWING } = pages[0].defaultView.Node;
        regions.sort((a, b) => {
            if (a === b) return 0;
            if (a.role === 'title') return -1;
            if (b.role === 'title') return 1;
            return a.nodes[0].compareDocumentPosition(b.nodes[0]) & DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
        });
        const rule = {
            schemaVersion: 3,
            name: 'judged',
            applicability: { hostname, anchors: [{ selector: anchor, min: 1, max: 1 }] },
            regions: regions.map(({ role, selector }) => ({ role, selector, multiple: false, required: true })),
            exclude: [],
            reveal: [],
            provenance: { model, inductionPages: pages.length, createdAt },
        };
        const notes = [];
        rule.exclude = chooseExcludes(contexts, regions, notes);
        const failures = contexts.flatMap(({ doc }, i) => v3.validate(rule, doc).reasons
            .map(reason => `Page ${i + 1} rejected the rule (${reason}).`));
        if (failures.length) {
            failures.forEach(failure => invalid.add(failure));
            continue;
        }
        // Unique renderable matches above satisfy the renderer's region-count check.
        const results = contexts.map(page => measure(page, v3.text(v3.render(page.doc, rule))));
        const lost = results.reduce((sum, result) => sum + result.lostProtected.length, 0);
        const clutter = results.reduce((sum, result) => sum + result.keptClutterChars, 0);
        candidates.push({ rule, notes, pages: results, lost, clutter });
    }

    candidates.sort((a, b) => a.lost - b.lost || a.clutter - b.clutter || a.rule.regions.length - b.rule.regions.length);
    if (!candidates.length) {
        if (!roles.size) invalid.add('No protected blocks have been labelled.');
        return { rule: null, notes: [...autoNotes, ...invalid], pages: contexts.map(page => measure(page)) };
    }
    const { rule, notes, pages: results, lost } = candidates[0];
    if (lost) notes.unshift(`Every valid variant loses protected text. This rule loses ${lost} protected block(s).`);
    return { rule, notes: [...autoNotes, ...notes], pages: results };
}

module.exports = { compile, selectorCandidates };
