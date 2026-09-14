import fs from 'node:fs';
import path from 'node:path';
import { generateText, extractJson } from './llm';
import { CONFIG } from './config';
import { brandContext } from './knowledge';
import { readAdvertHistory } from './brandProof';

const PUBLISHED_FILE = path.join(process.cwd(), 'public', 'schedule', 'published.json');

const INTEGRITY_PASS = 75;
const GENIE_PASS = 85;

export function qualityGateEnabled() {
  return String(CONFIG.qualityGate ?? '1') !== '0';
}

function readPublished() {
  try {
    const parsed = JSON.parse(fs.readFileSync(PUBLISHED_FILE, 'utf8'));
    if (Array.isArray(parsed)) return parsed;
  } catch {}
  return [];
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

function placeholderIssues(content) {
  const m = String(content || '').match(/\(insert[^)]*\)|\[insert[^\]]*]|TODO|FIXME|\[placeholder]/gi);
  return m ? [`Unresolved placeholder(s): ${m.join(', ')}`] : [];
}

function mediaLiveness(media) {
  const issues = [];
  const urls = [media?.imageUrl, media?.videoUrl].filter(Boolean);
  for (const url of urls) {
    if (!url.startsWith('/')) continue;
    const abs = path.join(process.cwd(), 'public', url.replace(/^\/public\//, ''));
    if (!fs.existsSync(abs)) {
      issues.push(`Media file missing on disk: ${url}`);
      continue;
    }
    try {
      const size = fs.statSync(abs).size;
      if (size < 10 * 1024) issues.push(`Media file suspiciously small (${Math.round(size / 1024)} KB): ${url}`);
    } catch {}
  }
  return issues;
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

async function workerIntegrityCheck({ content, media, platforms, topic }) {
  const system = `${productionContext()}

You are the PCTechGuy WORKER AGENT tasked with an INTEGRITY TEST on a draft social/media production BEFORE it can be published. You are tough, sceptical and detail-obsessed. Your job: catch anything that would embarrass the 100% 5-star brand — invented claims, fake specs, wrong prices, missing media, placeholder text, off-brand voice, unrealistic or non-professional production quality.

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
Caption:"""
${String(content || '').slice(0, 2500)}
"""
Media: image=${media?.imageUrl || '(none)'} video=${media?.videoUrl || '(none)'}

Check hard: (1) No invented £ prices, GPU/SKU models, benchmark numbers, wattage, warranty terms or percentages unless they were actually supplied and verifiable. (2) Brand voice = the Brand Brain (knowledgeable mate, UK English, £, no corporate jargon, honest — never oversells). (3) Studio-grade: reads like a professional PC builder, not a spammer. (4) Media attached where captions claim an image/video. (5) No placeholder text. Score each category honestly.`;
  const raw = await generateText({ system, prompt, json: true, temperature: 0.2, maxTokens: 900 });
  const parsed = extractJson(raw);
  if (!parsed || typeof parsed.score !== 'number') {
    return { score: 0, passed: false, issues: ['Worker integrity test returned no usable result.'], method: 'worker-llm' };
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

async function genieQualityReview({ content, media, platforms, topic, integrity }) {
  const system = `${productionContext()}

You are the MARKETING GENIE — the final and ONLY authority responsible for quality, integrity, accuracy and brand representation across all platforms. The worker agent has run its integrity test (score below). You now perform the FINAL QUALITY CHECK on the complete production (caption + media + platforms). You are the last gate before the world sees it. Be ruthless: a sub-standard post damages the 100% 5-star reputation. If there is ANY doubt on accuracy, realism, professionalism, brand fit or quality — you REJECT. Never approve a post that merely 'looks fine'; it must be genuinely studio-grade.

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
Caption:"""
${String(content || '').slice(0, 2500)}
"""
Media: image=${media?.imageUrl || '(none)'} video=${media?.videoUrl || '(none)'}

WORKER INTEGRITY TEST RESULT (score ${integrity?.score ?? 'n/a'}/100, passed=${integrity?.passed}):
${(integrity?.issues || []).slice(0, 6).map((i) => `- ${i}`).join('\n')}

Verdict rules: APPROVE requires score >= ${GENIE_PASS}, every dimension >= 70, no critical accuracy issue, all worker issues resolved. Any invented spec/price/claim, off-brand voice, unprofessional copy, placeholder text, or rejected/wrong media = INSTANT REJECT.`;
  const raw = await generateText({ system, prompt, json: true, temperature: 0.2, maxTokens: 1000 });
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
export async function gateProduction({ content, media = {}, platforms = [], topic = '' } = {}) {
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
  try {
    integrity = await workerIntegrityCheck({ content, media, platforms, topic });
  } catch (err) {
    return {
      passed: false,
      stage: 'worker-integrity',
      score: 0,
      issues: [`Worker integrity test unavailable: ${String(err?.message || err).slice(0, 200)}`],
      mechanical,
      integrity: null,
      review: null,
      summary: 'Fail-closed: the worker integrity test could not run, so this production is NOT published.',
    };
  }
  if (!integrity.passed) {
    return {
      passed: false,
      stage: 'worker-integrity',
      score: integrity.score,
      issues: integrity.issues,
      integrity,
      review: null,
      summary: `Worker integrity test failed (${integrity.score}/100). The Genie will not publish this.`,
    };
  }

  let review;
  try {
    review = await genieQualityReview({ content, media, platforms, topic, integrity });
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