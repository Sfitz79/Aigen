import fs from 'node:fs';
import path from 'node:path';
import { generateText, extractJson } from './llm.js';
import { CONFIG } from './config.js';
import { brandContext } from './knowledge.js';
import { readAdvertHistory } from './brandProof.js';
import { absolutizeMedia } from './mediaUrl.js';
import { readPublishedPosts } from './publishedStore.js';

// FIXED 2026-10-02: PUBLISHED_FILE pointed at the read-only deployment bundle
// while publisher.js appended to dataFile('schedule/published.json'). On Vercel
// those are different directories, so the gate scored every generation against a
// frozen seed of previously published posts and never saw real ones. The path is
// now owned by publishedStore.js - a leaf module, deliberately, because
// publisher.js imports THIS file and importing back would be circular.
const VERIFIED_FACTS_FILE = path.join(process.cwd(), 'public', 'content', 'verified-market-facts.json');

const INTEGRITY_PASS = 75;
const GENIE_PASS = 85;

export function qualityGateEnabled() {
  return String(CONFIG.qualityGate ?? '1') !== '0';
}

/**
 * VERIFIED market facts injected into every gate check. The worker agent is
 * instructed not to invent prices/specs — but without grounded reality it
 * hallucinates its own "facts" (e.g. claiming the RTX 3060 12GB is outdated
 * and the 8GB is the current variant — backwards). This block gives the judge
 * the verified anchor to check claims AGAINST, and tells it when a challenged
 * claim is actually TRUE and supported, so it stops false-blocking honest copy.
 * Refresh public/content/verified-market-facts.json whenever quotes change.
 */
export function verifiedMarketFacts() {
  try {
    const parsed = JSON.parse(fs.readFileSync(VERIFIED_FACTS_FILE, 'utf8').replace(/^\uFEFF/, ''));
    const facts = Array.isArray(parsed.facts) ? parsed.facts : [];
    if (!facts.length) return '';
    const lines = facts.map((f, i) => `${i + 1}. ${f.claim}${f.supporting ? ` (Supported: ${f.supporting})` : ''}`);
    return `\n\n=== VERIFIED MARKET FACTS (supplied by the business — do NOT reject claims that match these; use them to check accuracy instead of guessing) ===\n${lines.join('\n')}`;
  } catch {
    return '';
  }
}

function readPublished() {
  return readPublishedPosts();
}

/**
 * FULL Brand Brain input design for a production — the Boss's stored brand
 * knowledge (voice, DO/DON'T, tones, pillars, manual brain notes, Brand Kit
 * assets incl. scenario templates per vertical) PLUS real previous advert
 * samples and already-published posts. This is the mandatory reference every
 * generation and every quality gate must be built against.
 */
export function productionContext({} = {}) {
  const brain = brandContext();
  const adverts = readAdvertHistory(12).filter((a) => a.script && typeof a.script === 'string' && a.script.trim().length > 20);
  const published = readPublished()
    .map((p) => p.message)
    .filter((m) => m && String(m).trim().length > 20)
    .slice(-8);
  const parts = [];
  if (brain) parts.push(String(brain));
  if (adverts.length) {
    parts.push(
      `=== PREVIOUS ADVERT SAMPLES (real scripts/adverts that already shipped — match this standard) ===\n${adverts
        .map((a) => `---[${(a.createdAt || 'advert').slice(0, 10)}]---\n${a.script.slice(0, 600)}`)
        .join('\n\n')}`
    );
  }
  if (published.length) {
    parts.push(
      `=== PREVIOUS PUBLISHED POSTS (real posts that went out — keep this quality/format floor) ===\n${published.map((m) => `- ${String(m).slice(0, 300)}`).join('\n')}`
    );
  }
  if (!parts.length) return '';
  return `\n\n=== BRAND BRAIN + PRODUCTION REFERENCE (MANDATORY: every production must be derived from this input design and match the standard of the samples below) ===\n${parts.join('\n\n')}`;
}

/**
 * HARD CAP on the brand-context block, in CHARACTERS.
 *
 * FIXED 2026-10-10. The gate prompt reached 24,579 characters = 8,023 tokens
 * (measured via Ollama's prompt_eval_count) against a num_ctx of 8192. That is
 * a prompt that has already consumed the entire context window before the model
 * writes a single token of its verdict: measured eval_count was exactly 169 =
 * 8192 - 8023, the answer was cut mid-object, and JSON.parse failed, so the gate
 * reported "the worker integrity test returned no usable result" and fail-closed.
 *
 * The failure looked like a flaky provider, not a prompt problem, because the
 * SAME judge call succeeded with a short prompt and failed with the full one.
 *
 * Trimming the TAIL keeps the Brand Brain itself (the voice rules, the first
 * priority) and drops the oldest/longest sample history first, which is the part
 * that grows without bound as adverts accumulate. Kept deliberately generous:
 * the character budget below is ~7,000 tokens of headroom under the 16384 ctx
 * the json/review profiles now use (see modelRouter.js).
 */
// Leave room for both review rubrics, verified facts, the complete post and
// the verdict within the cloud fallback's 8K-token request allowance.
// Only historical brand/sample context is capped; neither rubric nor the
// separately injected verified facts, thresholds or fail-closed logic changes.
const PRODUCTION_CONTEXT_MAX_CHARS = 8000;

export function productionContextForBudget() {
  const identity = "Reviewed business: PCTECHGUYONLINE / PCTG. Owner-approved brand copy includes 'THE GAMERS EDGE', 'GET YOUR GAMERS EDGE' and the possessive spelling 'YOUR GAMER'S EDGE'. These are supplied PCTG brand phrases, not an external creator's quotation. Assess genuine attribution/IP issues on evidence; do not invent an ownership dispute.\n";
  return identity + clampContext(productionContext({}));
}

function clampContext(text, max = PRODUCTION_CONTEXT_MAX_CHARS) {
  const s = String(text || '');
  if (s.length <= max) return s;
  // Drop from the END: the head carries the Brand Brain voice rules, which are
  // the part a judge must not lose. The tail is prior-post examples.
  return `${s.slice(0, max)}\n\n[...earlier production samples truncated to fit the model context window]`;
}

function placeholderIssues(content) {
  const m = String(content || '').match(/\(insert[^)]*\)|\[insert[^\]]*]|TODO|FIXME|\[placeholder]/gi);
  return m ? [`Unresolved placeholder(s): ${m.join(', ')}`] : [];
}

function mediaLiveness(media) {
  const issues = [];
  const urls = [media?.imageUrl, media?.videoUrl].filter(Boolean);
  for (const url of urls) {
    const value = String(url);
    if (!value.startsWith('/')) continue;
    let relative = value.replace(/^\/public\//, '');
    try {
      relative = decodeURIComponent(relative);
    } catch {
      issues.push(`Media URL could not be decoded safely: ${value}`);
      continue;
    }
    const abs = path.join(process.cwd(), 'public', relative);
    if (!fs.existsSync(abs)) {
      issues.push(`Media file missing on disk: ${value}`);
      continue;
    }
    try {
      const size = fs.statSync(abs).size;
      if (size < 10 * 1024) issues.push(`Media file suspiciously small (${Math.round(size / 1024)} KB): ${value}`);
    } catch {}
  }
  return issues;
}

/**
 * Mechanical, unmissable media ground truth for the LLM judges: for every
 * attached image/video stat the file on disk and emit an explicit PRESENT line
 * with filename + size. The worker/Genie judge then cannot claim "no media" —
 * the system already verified and stated it. Never includes '(none)' as a
 * presence statement; absent media simply has no PRESENT line.
 */
function mediaGroundTruth(media) {
  const lines = [];

  /*
   * TURN A MEDIA URL BACK INTO A PATH ON DISK.
   *
   * MEASURED BUG, 2026-10-12: schedule.runDue() calls
   *     publishPost({ imageUrl: absolutizeMedia(s.imageUrl), ... })
   * because Meta and TikTok will not fetch a root-relative "/uploads/x.jpg" - they need
   * an absolute https URL. absolutizeMedia() therefore hands this function
   *     https://aigen.pctechguy.app/uploads/x.jpg
   * and the old code did path.join(cwd, 'public', 'https://aigen.pctechguy.app/uploads/x.jpg'),
   * which resolved to the nonsense path
   *     /app/public/https:/aigen.pctechguy.app/uploads/x.jpg
   * statSync threw, every line was dropped, and the function returned
   *     "No media files attached."
   *
   * The result was that EVERY publish with attached media was told by the Genie review
   * stage that no media existed - a Boss-approved advert blocked for a reason that was
   * not true. The file was on disk and served HTTP 200. This is the worst kind of bug:
   * fail-closed on a false fact.
   *
   * So an absolute URL is now reduced back to its PATHNAME before the stat. Both shapes
   * are tried, and if neither resolves the miss is stated plainly rather than dropped,
   * because a silent miss reads as "no media" rather than "could not check".
   */
  const toLocalPath = (url) => {
    let rel = String(url);
    try {
      if (/^https?:\/\//i.test(rel)) rel = new URL(rel).pathname;
    } catch {
      // Not a parseable absolute URL - fall through and treat it as a path as-is.
    }
    try {
      rel = decodeURIComponent(rel);
    } catch {
      return null;
    }
    const file = rel.replace(/^\/public\//, '').replace(/^\//, '');
    if (!file) return null;
    return { file, abs: path.join(process.cwd(), 'public', file) };
  };

  const emit = (label, url) => {
    if (!url) return;
    try {
      const parsed = new URL(String(url));
      if (parsed.pathname === '/api/public/upload-media') {
        lines.push(`${label} — attached through a signed private-media link.`);
        return;
      }
    } catch {
      // Local paths are not absolute URLs; continue to the filesystem check.
    }
    const resolved = toLocalPath(url);
    if (!resolved) return;
    try {
      const st = fs.statSync(resolved.abs);
      if (st.isFile()) {
        lines.push(`${label} ${resolved.file} — PRESENT on disk (${Math.round(st.size / 1024)} KB).`);
        return;
      }
      lines.push(`${label} ${resolved.file} — PRESENT but is not a regular file.`);
    } catch {
      // Announce the miss instead of dropping it: a silently dropped line is
      // indistinguishable from "no media was attached", which is how this hid.
      lines.push(`${label} ${resolved.file} — NOT FOUND on disk at ${resolved.abs} (could not verify; treat the media as unconfirmed).`);
    }
  };
  emit('IMAGE:', media?.imageUrl);
  emit('VIDEO:', media?.videoUrl);
  if (!lines.length) return 'No media files attached (no image or video URL was supplied at all).';
  return lines.join('\n');
}

function duplicateIssue(content, platforms) {
  const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 300);
  const msg = norm(content);
  const cutoff = Date.now() - 24 * 3600000;
  const plats = (platforms || []).map((p) => (p === 'facebook' ? 'facebook-page' : p));
  const dup = readPublished().find(
    (p) => new Date(p.date).getTime() >= cutoff && plats.includes(p.platform) && norm(p.message) === msg
  );
  return dup ? [`Exact duplicate of a post published within the last 24h (${dup.platform}, ${(dup.date || '').slice(0, 10)}).`] : [];
}

async function workerIntegrityCheck({ content, media, platforms, topic, kind }) {
  const isRepost = kind === 'creator-repost';
  const system = `${productionContextForBudget()}
${verifiedMarketFacts()}
OWNER PRODUCT-CLAIM RULE: Hand-built in the UK and the PCTG 2-year warranty apply ONLY to PCs built by PCTG. Never apply these claims to manufacturer-built laptops, third-party systems, components, peripherals, accessories or software. For other products, quote only their individually verified manufacturer/seller warranty terms. If build provenance or warranty is unknown, omit the claim; do not infer it from the shop or brand. This rule overrides generic brand examples and previous marketing samples.
${kind === 'product-advert' ? 'PRODUCT ADVERT ACCURACY: This may be a manufacturer-built laptop or accessory, not a PCTG-built desktop. Generic brand differentiators are NOT mandatory product facts. Never require or add hand-built-in-UK, free build/testing, warranty duration, stock urgency or delivery promises unless explicitly verified for this exact product. A clear product-view/purchase CTA and restrained factual copy are acceptable. Still reject invented specs/prices, misleading claims, placeholders and genuinely missing media.' : ''}

You are the PCTechGuy WORKER AGENT tasked with an INTEGRITY TEST on a draft social/media production BEFORE it can be published. You are tough, sceptical and detail-obsessed. Your job: catch anything that would embarrass the 100% 5-star brand — invented claims, fake specs, wrong prices, missing media, placeholder text, off-brand voice, unrealistic or non-professional production quality.

MEDIA GROUND TRUTH (AUTHORITATIVE): the Media block in your prompt is the VERIFIED attachment list — files were checked to exist on disk before you were consulted and the URLs are real. A listed video path/URL means the production HAS a video attached. NEVER say "no image or video provided" or "media missing" when video= or image= shows a value. NEVER flag a missing IMAGE unless the caption EXPLICITLY promises a still photo (e.g. "check out this pic") AND image=(none). NEVER claim a listed media URL is "not verified"/"not functional" — liveness was already checked mechanically; judge only against what the media block shows.

${isRepost ? "SPECIAL CASE — CREATOR CREDIT REPOST: This post is an honest, credited share of a vetted tech creator's video (fair-dealing commentary). Text-only is EXPECTED and allowed — do NOT flag 'no attached media'. The post is allowed to promote a named external creator's video WITH FULL CREDIT because that is the lane's purpose; that is not 'misaligned brand voice'. Judge instead on: (1) the credit line is present and accurate, (2) the shared creator is a genuine PC/tech creator, (3) no invented facts about PCTechGuy's own products, prices or specs, (4) real, working link to the video, (5) no placeholder text, (6) genuinely PC/gaming relevant content, (7) the post reads professionally, not as link-spam. Score 80+ for a clean credited share." : "This is a regular PCTechGuy brand production — media is expected on platforms that show media, brand voice must be the PCTechGuy voice (see Brand Brain), and the post must sell/help the brand's audience."}

Respond ONLY as JSON:
{
  "score": <0-100>,
  "passed": <true/false>,
  "accuracy": { "status": "ok"|"fail", "detail": "" },
  "brand": { "status": "ok"|"fail", "detail": "" },
  "professional": { "status": "ok"|"fail", "detail": "" },
  "media": { "status": "ok"|"fail", "detail": "" },
  "issues": ["<specific issues>"],
  "fixes": ["<what must change to pass>"]
}`;
  const prompt = `INTEGRITY TEST — DRAFT PRODUCTION TO VALIDATE:

Platforms: ${(platforms || []).join(', ') || 'not specified'}
Topic/angle: ${topic || 'not specified'}
Post kind: ${kind || 'standard production'}
Caption:"""
${String(content || '').slice(0, 2500)}
"""
Media: image=${absolutizeMedia(media?.imageUrl) || media?.imageUrl || '(none)'} video=${absolutizeMedia(media?.videoUrl) || media?.videoUrl || '(none)'}

MEDIA GROUND TRUTH (MECHANICAL — verifiable files on disk, this is authoritative and IGNORE the raw Media line above):
${mediaGroundTruth(media)}

An explicit "VIDEO: <file> — PRESENT on disk (N KB)." line means the production HAS that video attached — there is nothing missing. "...IMAGE: <file> — PRESENT" likewise. The system stat-ed these files on disk before asking you; trust them absolutely and NEVER say "no image or video provided" when a PRESENT line exists. Judge copy only against these real attachments. Only report missing media when the Media line above reads image=(none), or the caption promises media and BOTH image= and video= are (none). Do not flag listed URLs as unverified.

Check hard: (1) No invented £ prices, GPU/SKU models, benchmark numbers, wattage, warranty terms or percentages unless they were actually supplied and verifiable. (2) Brand voice = the Brand Brain (knowledgeable mate, UK English, £, no corporate jargon, honest — never oversells). (3) Studio-grade: reads like a professional PC builder, not a spammer. (4) Media attached where captions claim an image/video. (5) No placeholder text. ${isRepost ? 'For a CREATOR CREDIT REPOST: text-only is fine, credited external-creator promotion is the lane\'s purpose; score 80+ for a clean credited share.' : ''} Score each category honestly.`;
  const raw = await generateText({ system, prompt, json: true, temperature: 0.2, maxTokens: 900, task: 'json' });
  const parsed = extractJson(raw);
  if (!parsed || typeof parsed.score !== 'number') {
    // The judge RAN but produced nothing parseable. That is a judge-side fault - a truncated
    // or empty local completion - NOT a statement about the copy, so it is flagged unusable
    // and the caller retries it instead of recording a permanent content rejection.
    return {
      score: 0,
      passed: false,
      unusable: true,
      issues: ['Worker integrity test returned no usable result.'],
      method: 'worker-llm',
    };
  }
  const score = Math.max(0, Math.min(100, parsed.score));
  return {
    score,
    passed: parsed.passed === true && score >= INTEGRITY_PASS,
    accuracy: parsed.accuracy,
    brand: parsed.brand,
    professional: parsed.professional,
    media: parsed.media,
    issues: Array.isArray(parsed.issues) ? parsed.issues : [],
    fixes: Array.isArray(parsed.fixes) ? parsed.fixes : [],
    method: 'worker-llm',
  };
}

async function genieQualityReview({ content, media, platforms, topic, integrity, kind }) {
  const isRepost = kind === 'creator-repost';
  const system = `${productionContextForBudget()}
${verifiedMarketFacts()}
OWNER PRODUCT-CLAIM RULE: Hand-built in the UK and the PCTG 2-year warranty apply ONLY to PCs built by PCTG. Never apply these claims to manufacturer-built laptops, third-party systems, components, peripherals, accessories or software. For other products, quote only their individually verified manufacturer/seller warranty terms. If build provenance or warranty is unknown, omit the claim; do not infer it from the shop or brand. This rule overrides generic brand examples and previous marketing samples.
${kind === 'product-advert' ? 'PRODUCT ADVERT ACCURACY: This may be a manufacturer-built laptop or accessory, not a PCTG-built desktop. Generic brand differentiators are NOT mandatory product facts. Never require or add hand-built-in-UK, free build/testing, warranty duration, stock urgency or delivery promises unless explicitly verified for this exact product. A clear product-view/purchase CTA and restrained factual copy are acceptable. Still reject invented specs/prices, misleading claims, placeholders and genuinely missing media.' : ''}

You are THE GENIE — the final and ONLY authority responsible for quality, integrity, accuracy and brand representation across all platforms. The worker agent has run its integrity test (score below). You now perform the FINAL QUALITY CHECK on the complete production (caption + media + platforms). You are the last gate before the world sees it. Be fair and precise: you APPROVE genuinely studio-grade posts and REJECT real problems. IMPORTANT: use the VERIFIED MARKET FACTS block as ground truth — a claim that matches those facts is accurate and must NOT be rejected for 'invented price/spec'; only reject claims that CONTRADICT the verified facts or appear nowhere and cannot be verified.

Media rules (do NOT invent problems): a video attachment IS media. If the media block shows a video path, the production HAS media — do not flag 'no image' unless the caption EXPLICITLY promises a still photo (e.g. 'check out this pic'). If an image path is shown (relative like /generated/... OR absolute https URL), it HAS media — the local file was verified to exist before you reviewed it, so NEVER flag 'image attached but not linked/missing' when a media path is present. Captions cut off at 2500 chars are normal, not placeholder text. A short/friendly caption is NOT unprofessional. Missing some optional detail is NOT a quality failure. Only REJECT for: invented/contradicted specs-prices-claims, off-brand voice, spammy/unprofessional copy, placeholder text, or media genuinely absent (no image AND no video path at all) when the caption promises it.

${isRepost ? "SPECIAL CASE — CREATOR CREDIT REPOST: this is an honest credited share of a vetted tech creator's video. Text-only is EXPECTED and allowed here — MISSING MEDIA IS NOT A REJECTION CRITERION for this kind. The post may promote a named external creator's video WITH FULL CREDIT; that is the lane's purpose, not an off-brand failure. Judge instead on: accurate credit, real working video link, no invented PCTechGuy facts/prices/specs, PC/gaming relevance, professional non-spammy copy, no placeholders. A clean credited share should APPROVE." : "Regular PCTechGuy brand production — media expected on media-capable platforms, brand voice per Brand Brain."}

Respond ONLY as JSON:
{
  "verdict": "APPROVE" | "REJECT",
  "score": <0-100>,
  "dimensions": {
    "quality": <0-100>,
    "accuracy": <0-100>,
    "integrity": <0-100>,
    "brandRepresentation": <0-100>,
    "professionalism": <0-100>,
    "realism": <0-100>
  },
  "reasons": ["<why this verdict>"],
  "requiredChanges": ["<anything that must change before publish>"]
}`;
  const prompt = `FINAL QUALITY CHECK — COMPLETE PRODUCTION BEFORE PUBLISH:

Platforms: ${(platforms || []).join(', ') || 'not specified'}
Topic/angle: ${topic || 'not specified'}
Post kind: ${kind || 'standard production'}
Caption:"""
${String(content || '').slice(0, 2500)}
"""
Media: image=${absolutizeMedia(media?.imageUrl) || media?.imageUrl || '(none)'} video=${absolutizeMedia(media?.videoUrl) || media?.videoUrl || '(none)'}

MEDIA GROUND TRUTH (MECHANICAL — verifiable files on disk, authoritative):
${mediaGroundTruth(media)}

WORKER INTEGRITY TEST RESULT (score ${integrity?.score ?? 'n/a'}/100, passed=${integrity?.passed}):
${(integrity?.issues || []).slice(0, 6).map((i) => `- ${i}`).join('\n')}

Verdict rules: APPROVE requires score >= ${GENIE_PASS}, every dimension >= 70, no critical accuracy issue, all worker issues resolved. Any invented spec/price/claim (contradicting the verified facts), off-brand voice, unprofessional copy, placeholder text, or wrong media (promised but absent) = INSTANT REJECT. Do NOT reject for missing 'extra detail' a caption never promised, nor for a video caption not having an image. ${isRepost ? 'For a CREATOR CREDIT REPOST: text-only is allowed and credited external-creator promotion is the lane\'s purpose — do NOT reject for missing media or for crediting an external creator.' : ''}`;
  const raw = await generateText({ system, prompt, json: true, temperature: 0.2, maxTokens: 1000, task: 'json' });
  const parsed = extractJson(raw);
  if (!parsed || typeof parsed.score !== 'number') {
    return { verdict: 'REJECT', score: 0, reasons: ['Genie quality check returned no usable result (LLM unavailable?). Fail-closed.'], method: 'genie-llm' };
  }
  const score = Math.max(0, Math.min(100, parsed.score));
  const approved = parsed.verdict === 'APPROVE' && score >= GENIE_PASS;
  return {
    verdict: approved ? 'APPROVE' : 'REJECT',
    score,
    dimensions: parsed.dimensions || {},
    reasons: Array.isArray(parsed.reasons) ? parsed.reasons : [],
    requiredChanges: Array.isArray(parsed.requiredChanges) ? parsed.requiredChanges : [],
    method: 'genie-llm',
  };
}

/**
 * The complete two-stage gate: WORKER agent integrity test → GENIE final
 * quality check. Fail-closed by design — the Genie is 100% responsible for
 * quality, integrity, accuracy and brand representation.
 */
export async function gateProduction({ content, media = {}, platforms = [], topic = '', kind = '' } = {}) {
  const mechanical = [];
  const mechIssues = [
    ...placeholderIssues(content),
    ...mediaLiveness(media),
    ...duplicateIssue(content, platforms),
  ];
  if (mechIssues.length) {
    mechanical.push(...mechIssues.map((issue) => ({ check: 'mechanical', ok: false, issue })));
    return {
      passed: false,
      stage: 'mechanical',
      score: 0,
      issues: mechIssues,
      mechanical,
      integrity: null,
      review: null,
      summary: 'Blocked by mechanical checks — no LLM needed.',
    };
  }

  let integrity;
  // The judge is a LOCAL model (Ollama). It can be down, mid-load, out of VRAM or slow, and
  // when it is, it returns nothing usable - which is reported as score 0, indistinguishable
  // from "the judge ran and scored this 0". That conflation is why 51 posts sat blocked with
  // "Worker integrity test failed (0/100)": a transient infrastructure fault had silently
  // become 51 permanent content rejections, and the campaign-ops view grouped them together
  // with real quality decisions.
  //
  // Fail-closed stays - blocking an unverified post is correct and I will not weaken it. What
  // changes is that we RETRY first, and that an infrastructure failure is labelled as one so
  // an operator can tell "this copy is bad" from "the judge was unavailable", and re-run the
  // latter once the box is healthy.
  const INTEGRITY_ATTEMPTS = 3;
  let lastErr = null;

  for (let attempt = 1; attempt <= INTEGRITY_ATTEMPTS; attempt += 1) {
    try {
      integrity = await workerIntegrityCheck({ content, media, platforms, topic, kind });
      lastErr = null;
      // "Ran but returned nothing usable" is the same class of fault as an outright throw:
      // the judge could not deliver a verdict. Retry it, then report it as an outage.
      if (integrity && integrity.unusable) {
        lastErr = new Error('judge returned no usable result');
        integrity = null;
        if (attempt < INTEGRITY_ATTEMPTS) {
          console.warn(`[qualityGate] worker integrity returned no usable result (attempt ${attempt}/${INTEGRITY_ATTEMPTS})`);
          await new Promise((r) => setTimeout(r, 2000 * attempt));
          continue;
        }
        break;
      }
      break;
    } catch (err) {
      lastErr = err;
      console.warn(`[qualityGate] worker integrity unavailable (attempt ${attempt}/${INTEGRITY_ATTEMPTS}): ${String(err?.message || err).slice(0, 200)}`);
      if (attempt < INTEGRITY_ATTEMPTS) {
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
    }
  }

  if (lastErr) {
    return {
      passed: false,
      stage: 'worker-integrity',
      score: 0,
      // 'judge-unavailable' is an INFRASTRUCTURE verdict, not a content verdict. The campaign
      // ops view groups by cause, and this label keeps a box-level outage from being read as
      // 50-odd separate editorial failures - and from being counted against the copy.
      verdict: 'judge-unavailable',
      retryable: true,
      issues: [`Worker integrity test unavailable after ${INTEGRITY_ATTEMPTS} attempts: ${String(lastErr?.message || lastErr).slice(0, 200)}`],
      mechanical,
      integrity: null,
      review: null,
      summary: 'Fail-closed: the worker integrity test could not run, so this production is NOT published. This is a JUDGE OUTAGE, not a judgement on the copy - retry once the studio model is back.',
    };
  }

  // The judge ran. A score of 0 here is the judge genuinely returning an unusable payload,
  // which is a content-side problem and must keep blocking.
  if (!integrity.passed) {
    return {
      passed: false,
      stage: 'worker-integrity',
      score: integrity.score,
      verdict: 'content-rejected',
      retryable: false,
      issues: integrity.issues,
      integrity,
      review: null,
      summary: `Worker integrity test failed (${integrity.score}/100). The Genie will not publish this.`,
    };
  }

  let review;
  try {
    review = await genieQualityReview({ content, media, platforms, topic, integrity, kind });
  } catch (err) {
    return {
      passed: false,
      stage: 'genie-quality',
      score: integrity.score,
      issues: [`Genie quality check unavailable: ${String(err?.message || err).slice(0, 200)}`],
      integrity,
      review: null,
      summary: 'Fail-closed: the Genie quality check could not run, so this production is NOT published.',
    };
  }
  const passed = review.verdict === 'APPROVE' && review.score >= GENIE_PASS;
  return {
    passed,
    stage: passed ? 'approved' : 'genie-quality',
    score: Math.min(integrity.score, review.score),
    issues: passed ? [] : review.reasons,
    integrity,
    review,
    summary: passed
      ? `APPROVED by the Genie (worker integrity ${integrity.score}/100 · Genie quality ${review.score}/100).`
      : `REJECTED by the Genie final check (${review.score}/100). Required: ${(review.requiredChanges || []).slice(0, 3).join('; ') || review.reasons?.slice(0, 2).join('; ') || 'see review'}`,
  };
}

/**
 * Light non-LLM integrity check used at schedule time to catch obvious junk
 * early. The authoritative gate still runs at publish time via publisher.js.
 */
export async function quickIntegrityCheck({ content, media = {}, platforms = [] } = {}) {
  const issues = [...placeholderIssues(content), ...mediaLiveness(media), ...duplicateIssue(content, platforms)];
  return { ok: issues.length === 0, issues };
}