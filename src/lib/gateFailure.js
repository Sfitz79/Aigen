/**
 * TURNS A GATE FAILURE INTO SOMETHING THE BOSS CAN ACTUALLY FIX.
 *
 * WHY THIS EXISTS
 * ---------------
 * The gate used to report exactly one line:
 *
 *     "Quality gate block: Worker integrity test failed (0/100)."
 *
 * That is a score with no subject. It does not say WHAT was wrong, it does not quote
 * the offending words, and it offers no way forward - so the only response available was
 * to dismiss the draft, which throws away finished copy because of a fixable sentence.
 *
 * A real captured failure, measured on draft-1791726205592-47d8e0 (2026-10-11):
 * the stored message was 49 characters long and consisted only of a markdown heading,
 *
 *     "### 🟣 Post 1: Facebook (Community & Trust Focus)"
 *
 * i.e. a label, with no caption body. The gate was right to reject it. The message the
 * Boss saw gave him no way to learn that. This module says it in words.
 *
 * THE CONTRACT
 * ------------
 * Every finding is:
 *   - CATEGORISED, so problems group instead of arriving as an undifferentiated wall
 *   - QUOTED, with the actual offending text pulled out of the caption, so the Boss can
 *     find it without hunting
 *   - FIXABLE, naming the edit that clears it
 *   - EDITABLE: the Boss can rewrite the caption in the Owner Portal and re-approve
 *
 * It NEVER invents a problem. Every finding carries the source text that produced it.
 * If the gate returned nothing usable, that is reported as exactly that - not dressed
 * up as "bad writing".
 */

/**
 * CATEGORY DEFINITIONS.
 *
 * order matters: the first matching pattern wins for a given finding, so the specific
 * patterns (accuracy) are listed before the broad voice ones. A caption that invents a
 * GPU is an ACCURACY problem, and calling it a "voice" problem would be both wrong and
 * unhelpful - it would send the Boss to reword it rather than correct it.
 */
const CATEGORIES = [
  {
    id: 'accuracy',
    label: 'Possible inaccuracy',
    severity: 'critical',
    // Matched against the gate's own words. "invented", "contradict", "unverified",
    // "not a real", "cannot be verified" are the terms the integrity stage uses when it
    // means a factual claim, not a style one.
    patterns: [/invent(ed)?\b/i, /contradict/i, /not a real\b/i, /unverif/i, /cannot be verified/i,
      /factually (incorrect|wrong)/i, /does not exist/i, /misleading claim/i, /hallucinat/i],
    fix: 'Correct the claim, or remove it. Do not post a spec you cannot stand behind.',
  },
  {
    id: 'truncation',
    label: 'Caption incomplete',
    severity: 'critical',
    patterns: [/truncat/i, /ends abruptly/i, /incomplete/i, /cut off/i, /cut mid-/i],
    fix: 'The caption was cut short before it made its point. Re-send the full text — it will be re-checked from scratch.',
  },
  {
    id: 'media',
    label: 'Media problem',
    severity: 'critical',
    patterns: [/no image/i, /missing media/i, /media (is )?(absent|missing)/i, /without (an )?image/i,
      /image (is )?missing/i, /no video/i, /media genuinely absent/i],
    fix: 'Attach an image or video before approving.',
  },
  {
    id: 'placeholder',
    label: 'Unresolved placeholder',
    severity: 'critical',
    patterns: [/\(insert/i, /placeholder/i, /\[insert/i, /\[your\b/i, /lorem ipsum/i, /\bTBD\b/],
    fix: 'Replace the placeholder with a real value, or remove the sentence.',
  },
  {
    id: 'cta',
    label: 'Weak call to action',
    severity: 'minor',
    patterns: [/\bCTA\b/i, /call to action/i, /lacks a clear directive/i, /no clear (next step|ask)/i],
    fix: 'End with one clear next step — visit pctechguyonline.com or WhatsApp us for a build quote.',
  },
  {
    id: 'hashtags',
    label: 'Hashtags missing',
    severity: 'minor',
    patterns: [/hashtag/i, /no tags/i],
    fix: 'Add the standard set: #PCTechGuy #GamingPC #CustomPC #UKGaming #PCGaming.',
  },
  {
    id: 'voice',
    label: 'Off brand voice',
    severity: 'minor',
    patterns: [/voice/i, /tone/i, /corporate/i, /jargon/i, /unprofessional/i, /spammy/i, /passive/i],
    fix: 'Sound like a knowledgeable mate, not a marketing department. Short, direct, UK English.',
  },
  {
    id: 'engagement',
    label: 'Hook could be stronger',
    severity: 'minor',
    patterns: [/hook/i, /opening/i, /not engaging/i, /weak opening/i],
    fix: 'Lead with the thing that makes someone stop scrolling.',
  },
];

/** Pull the specific words out of an issue so the Boss can find them in the caption. */
function quoteFrom(issue, content) {
  const text = String(content || '');
  if (!text.trim()) return '';
  // 1. An explicit quoted fragment in the issue, e.g. "'Want one tuned like this? Ask us.'".
  const quoted = String(issue).match(/['"“”]([^'"“”]{6,120})['"“”]/);
  if (quoted) return quoted[1].trim();
  // 2. Otherwise quote the opening of the caption, which is where "too passive" and
  //    "weak hook" findings almost always point.
  const opening = text.trim().slice(0, 120);
  return /voice|tone|passive|hook|opening|cta|action/i.test(String(issue)) ? opening : '';
}

function classify(issue, content) {
  for (const c of CATEGORIES) {
    if (c.patterns.some((p) => p.test(issue))) return c;
  }
  return {
    id: 'other',
    label: 'Review needed',
    severity: 'minor',
    fix: 'Read the note below and adjust the caption.',
  };
}

/**
 * Build the specific, grouped, quoted failure report.
 *
 * @param {object} verdict  the gateProduction() result
 * @param {string} content  the caption that was actually submitted
 * @returns {{ headline: string, findings: object[], canEdit: boolean, raw: string[] }}
 */
export function explainGateFailure(verdict, content = '') {
  const integrityIssues = (verdict?.integrity?.issues || []).map(String).filter(Boolean);
  const reviewIssues = (verdict?.review?.issues || []).map(String).filter(Boolean);
  const topLevel = (verdict?.issues || []).map(String).filter(Boolean);

  // The integrity stage is the one that reports facts; the Genie review reports craft.
  // Keeping them separate matters, because a fact you cannot verify and a caption that
  // needs a stronger hook are different problems with different fixes.
  const raw = [...integrityIssues, ...reviewIssues, ...topLevel];

  // The "no usable result" fallback. Reported plainly: the gate could not judge, which
  // is NOT the same as "your copy is bad", and dressing it up as a quality verdict
  // would be the exact lie this module exists to stop.
  const unusable = raw.some((i) => /no usable result/i.test(i));

  const groups = new Map();
  for (const issue of raw) {
    if (/no usable result/i.test(issue)) continue;
    const cat = classify(issue, content);
    if (!groups.has(cat.id)) groups.set(cat.id, { ...cat, notes: [], quotes: [] });
    groups.get(cat.id).notes.push(issue);
    const q = quoteFrom(issue, content);
    if (q && !groups.get(cat.id).quotes.includes(q)) groups.get(cat.id).quotes.push(q);
  }

  // Criticals first - a fact we cannot stand behind outranks a hook that could be punchier.
  const findings = [...groups.values()].sort(
    (a, b) => (a.severity === 'critical' ? 0 : 1) - (b.severity === 'critical' ? 0 : 1)
  );

  const criticals = findings.filter((f) => f.severity === 'critical');
  const headline = unusable
    ? 'The quality gate could not complete its check, so nothing was published. This is not a judgement on your copy.'
    : criticals.length
      ? `${criticals.length} problem${criticals.length > 1 ? 's' : ''} must be fixed before this can publish.`
      : 'The caption reads as off-brand or weak. Edit it and approve again.';

  /*
   * A CAPTION THAT IS NOT A CAPTION.
   *
   * Measured on draft-1791726205592-47d8e0: the stored message was 49 characters and was
   * entirely a markdown heading - "### 🟣 Post 1: Facebook (Community & Trust Focus)" -
   * with no caption body at all. The gate correctly rejects that, but "quality gate
   * block 0/100" gives the Boss nothing to act on, and dismissing the draft throws away
   * the whole idea.
   *
   * So this case is detected and reported in its own words, with its own fix, rather than
   * being left to the generic paths above.
   */
  const caption = String(content || '').trim();
  // Strip the markdown hashes AND any decorative emoji/prefix characters the model adds
  // before the label. The measured failing draft was:
  //     "### 🟣 Post 1: Facebook (Community & Trust Focus)"
  // so a regex anchored straight at ^(post|facebook) never matched, because a purple
  // circle sat between the hashes and the word "Post". Stripping leading non-alphanumeric
  // characters first is what makes this case actually detectable rather than assumed.
  const labelBody = caption.replace(/^#{1,6}\s*/, '').replace(/^[^\p{L}\p{N}]+/u, '');
  const isBareLabel = caption.length > 0 && caption.length < 160 &&
    /^#{1,6}\s/.test(caption) &&
    /^(post|platform|caption|facebook|instagram|version)\b/i.test(labelBody);

  if (isBareLabel && !findings.some((f) => f.id === 'truncation' || f.id === 'accuracy')) {
    findings.unshift({
      id: 'no-caption',
      label: 'This is a heading, not a caption',
      severity: 'critical',
      quotes: [caption.slice(0, 120)],
      notes: [`The draft contains only the label "${caption.slice(0, 80)}" and no caption text.`],
      fix: 'Paste the actual post copy over this heading - the real caption was never saved into the draft. Save it, then Approve again.',
    });
  }

  return {
    headline: isBareLabel ? 'This draft has no caption text - only a heading label. The post copy was never saved into it.' : headline,
    canEdit: true,
    findings,
    unusable,
    raw,
    scores: {
      integrity: verdict?.integrity?.score ?? null,
      review: verdict?.review?.score ?? null,
    },
  };
}

/**
 * The single line shown in the publish-error field.
 *
 * It carries the headline AND the specific fixes, because this string is what ends up
 * in `lastPublishError` and is what the Boss reads on the draft row. A summary plus a
 * numbered list is still one string, so it survives being stored in a field.
 */
export function gateFailureMessage(verdict, content = '') {
  const r = explainGateFailure(verdict, content);
  if (!r.findings.length) {
    if (r.unusable) {
      return `${r.headline} Retry the check; if it continues to fail, review the media and connection before approving again.`;
    }
    const summary = String(verdict?.summary || 'blocked')
      .replace(/\([^)]*\b\d+\s*\/\s*100\b[^)]*\)/gi, '')
      .replace(/\b\d+\s*\/\s*100\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return `Quality gate block: ${summary}. Edit the caption and approve again.`;
  }
  const lines = [r.headline];
  for (const f of r.findings) {
    const note = f.notes[0] || '';
    lines.push(`${f.label}: ${note}`.trim());
    lines.push(`  FIX: ${f.fix}`);
  }
  lines.push('Edit the caption text in the draft, then Approve again to re-run this check.');
  return lines.join(' ')
    .replace(/\([^)]*\b\d+\s*\/\s*100\b[^)]*\)/gi, '')
    .replace(/\b\d+\s*\/\s*100\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}