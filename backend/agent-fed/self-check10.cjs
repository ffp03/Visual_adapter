'use strict';
const { SelfCheck9Views, READ9_PROMPT, SELFCHECK9_GUIDANCE } = require('./self-check9.cjs');

const READ10_PROMPT = READ9_PROMPT;
const SELFCHECK10_GUIDANCE = SELFCHECK9_GUIDANCE;

// 2026-12-16 (16d debugging, Next.js dev-26): exclude-removes-content counts text pieces, but
// dropped-exclude counted only whole labelled blocks. An exclude that cut part of a content
// block was reported as "removes content" while present and "removed only clutter" once
// dropped; the agent alternated and ended with no excludes. selfcheck10 reports dropped-exclude
// only when the text-level test (the merged-rule test) also finds no content removed.
class SelfCheck10Views extends SelfCheck9Views {
    droppedOnlyClutter(selector) { return this.previouslyRemovedClutter(selector); }
}

module.exports = { SelfCheck10Views, READ10_PROMPT, SELFCHECK10_GUIDANCE };
