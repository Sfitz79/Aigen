/**
 * text.js — shared text helper for brand-safe output.
 * Forces plain ASCII so generated copy never mangles into mojibake in
 * transit (CLI, PowerShell, social APIs, file writes).
 */

export function asciiSafe(text) {
  return String(text || '')
    .replace(/£|€|\$/g, 'GBP')
    .replace(/[\u2018\u2019\u201A\u2032]/g, "'")   // curly apostrophes
    .replace(/[\u201C\u201D\u201E\u2033]/g, '"')   // curly quotes
    .replace(/[\u2013\u2014\u2212]/g, '-')         // dashes
    .replace(/[…\u2026]/g, '...')
    .replace(/[\u00A0]/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
}

export default { asciiSafe };