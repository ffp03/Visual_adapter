'use strict';
// 2026-12-16 (16d H1 judgment): the reading-label audit (61 saved runs, r1/r2 labels vs the p1/p2
// references, split the way the scorer counts) found the reading's errors are category
// disagreements with the reference guideline (DESIGN-2026-11 section 2/2a), not noise:
// formal parts of a document (status, copyright notice, index, appendices, authors' addresses,
// inline version notes), an article's see-also / further-reading lists and product comparison
// tables were read as clutter though the guideline counts every body block of the document;
// gallery thumbnail labels, recommended-accessory lists inside a description and page
// maintenance notices were read as content though the guideline lists them as noise.
// selfcheck12 = selfcheck11 with the reading's definitions stated the guideline's way. The
// writer guidance and every check are unchanged. Paid reading check (30 dev sites, same blocks):
// required content read as clutter 3.3% -> 1.1%; the first wording also pulled site footer copyright
// lines and related-entries boxes into content, so those two phrases were narrowed.
const { SelfCheck11Views, READ11_PROMPT, SELFCHECK11_GUIDANCE } = require('./self-check11.cjs');

const CONTENT_OLD = /\ncontent = [^\n]*/, CLUTTER_OLD = /\nclutter = navigation[^\n]*?(?= A block marked inside)/;
const CONTENT12 = '\ncontent = every block of the document this page is about, however formal: its article, documentation or standard text including the abstract, status section, the document\'s own copyright or licence section, appendices, change notes inside the document, index, acknowledgements and authors\' addresses; inline notes such as added, changed or deprecated in a version; an article\'s own see-also and further-reading sections; figures with their captions and credits, code, data tables and FAQs; discussion posts and replies; listing entries; the product\'s description, specifications, comparison or version tables, stock/availability line, variant names, reviews and review summaries.';
const CLUTTER12 = '\nclutter = what the site puts around many pages or what points to other pages, products or services: navigation, menus, breadcrumbs, the site\'s copyright or licence line in the footer, related-entries or related-links boxes, in-page contents lists, tags, headers and footers, sidebars, related, recommended or "more from" items, accessory, bundle or essential-add-on lists and their blurbs (also inside a description), cart/quantity/share/save/print/feedback controls, image gallery controls and thumbnail labels (load image N, 1 / of N), rating or vote widgets, promos, guarantees and country-availability badges, newsletter, consent or embed placeholders and ads, site-wide notices or banners, notices about the page itself (this article is missing information, page last updated, show all updates), author bio boilerplate, test or implementation-status listings.';
const RULE12 = '\nWhen unsure: a block that is part of the document a reader opened is content; a block that would read the same around another page, or describes something else, is clutter.';

function readPrompt12(base) {
    if (!CONTENT_OLD.test(base) || !CLUTTER_OLD.test(base)) throw Error('read12-base-prompt-changed');
    return base.replace(CONTENT_OLD, CONTENT12).replace(CLUTTER_OLD, CLUTTER12 + RULE12);
}
const READ12_PROMPT = readPrompt12(READ11_PROMPT);
const SELFCHECK12_GUIDANCE = SELFCHECK11_GUIDANCE;

class SelfCheck12Views extends SelfCheck11Views {
    get readPrompt() { return READ12_PROMPT; }
}

module.exports = { SelfCheck12Views, READ12_PROMPT, SELFCHECK12_GUIDANCE, readPrompt12 };
