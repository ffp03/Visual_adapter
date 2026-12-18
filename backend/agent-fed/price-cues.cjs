'use strict';
const { redact, urls, emails } = require('../agent/privacy.cjs');

// Use actual, uppercase ISO codes. Ordinary words like "all" must not
// accidentally exempt the following digits from redaction.
const code = Intl.supportedValuesOf('currency').join('|');
const currency = String.raw`(?:\p{Sc}|(?<!\p{L})(?:${code})(?!\p{L}))`;
const amount = String.raw`(?:\d{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?`;
// Prefer the following amount in "1-9 $13.95". If a phone follows
// "12,50 EUR", leave the entire phone for redact instead.
const phone = String.raw`(?:\d{7,15}|\d{3}[-. ]\d{3}[-. ]\d{4})(?!\d)`;
const prefix = String.raw`${currency}\s*${amount}(?!\d|-\d)`;
const suffix = String.raw`(?<![\d.,-])${amount}\s*${currency}(?!\s*(?!${phone})\d)`;
const price = new RegExp(prefix + '|' + suffix, 'gu');
const privateToken = new RegExp(String.raw`${urls().source}|${emails().source}|@[\p{L}\p{N}_][\p{L}\p{N}_.-]*`, 'giu');

function priceCue(value) {
    const text = String(value ?? '').normalize('NFKC');
    // Protect whole URLs, emails and handles even if a price occurs inside
    // one. Pass uninterrupted runs between prices to the frozen phone filter.
    const tokens = text.matchAll(privateToken);
    let token = tokens.next().value, start = 0, result = '', firstPrice = -1;
    for (const match of text.matchAll(price)) {
        while (token && token.index + token[0].length <= match.index) token = tokens.next().value;
        if (token && token.index < match.index + match[0].length) continue;
        result += redact(text.slice(start, match.index));
        if (firstPrice < 0) firstPrice = result.length;
        result += match[0];
        start = match.index + match[0].length;
    }
    return { text: result + redact(text.slice(start)), firstPrice };
}

module.exports = { priceCue };
