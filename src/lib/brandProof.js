import fs from 'node:fs';
import path from 'node:path';
import { readBrief, readManualBrain, brandContext } from './knowledge.js';

const HISTORY_FILE = path.join(process.cwd(), 'public', 'adverts', 'history.json');

export function readAdvertHistory(limit = 30) {
  try {
    const hist = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8').replace(/^\uFEFF/, ''));
    if (!Array.isArray(hist)) return [];
    return hist.slice(0, limit).map((h) => ({
      id: h.id,
      createdAt: h.createdAt || '',
      script: h.script || '',
      inputs: h.inputs || {},
      result: h.result || null,
      error: h.error || '',
      status: h.status || '',
    }));
  } catch {
    return [];
  }
}

export function brandProofContext() {
  const brief = readBrief();
  const manual = readManualBrain();
  const adverts = readAdvertHistory(15);
  const parts = [];

  if (brief) {
    const b = brief;
    parts.push(`BRAND VOICE GUIDELINES:
- Voice: ${b.voice || 'unknown'}
- Audience: ${b.audience || 'unknown'}
- Tones to use: ${(b.tones || []).join('; ') || 'n/a'}
- Content pillars: ${(b.pillars || []).join('; ') || 'n/a'}
- Post formats that recur: ${(b.formats || []).join('; ') || 'n/a'}
- CTA style: ${b.cta || 'unknown'}
- DO: ${(b.doList || []).join('; ') || 'n/a'}
- AVOID: ${(b.dontList || []).join('; ') || 'n/a'}`
    );
  }

  if (manual && manual.length) {
    parts.push(`MANUAL BRAND KNOWLEDGE ADDED BY THE BOSS:
${manual.map((e) => `- [${e.type}] ${e.title || e.name || e.id}: ${String(e.content || e.description || '').slice(0, 300)}`).join('\n')}`);
  }

  if (adverts.length) {
    const scripts = adverts.filter((a) => a.script && typeof a.script === 'string' && a.script.trim().length > 20).slice(0, 8);
    if (scripts.length) {
      parts.push(`PREVIOUS ADVERT SCRIPTS (proof marketing against these — match the tone, style and structure that has worked before):
${scripts.map((a) => `---[${a.createdAt ? a.createdAt.slice(0, 10) : 'past ad'}]---\n${a.script.slice(0, 800)}`).join('\n\n')}`);
    }
  }

  if (!parts.length) return '';
  return `\n\n=== BRAND PROOFING REFERENCE (use this to check content is on-brand) ===\n${parts.join('\n\n')}`;
}

function scoreAgainstList(content, list, kind) {
  if (!Array.isArray(list) || list.length === 0) return { hits: 0, matched: [] };
  const lower = String(content).toLowerCase();
  const matched = [];
  // DON'T rules need real evidence (>=2 overlapping tokens) - a single common
  // word like "performance" is not proof of over-promising. Positive lists
  // (DO/tones/pillars) only need a single token hint to count as on-brand.
  const minTokens = kind === 'dont' ? 2 : 1;
  for (const rule of list) {
    const ruleStr = String(rule || '').toLowerCase();
    if (!ruleStr || ruleStr.length < 3) continue;
    const tokens = ruleStr.split(/[^a-z0-9]+/).filter((t) => t.length > 3);
    if (!tokens.length) continue;
    const hitTokens = tokens.filter((tok) => lower.includes(tok));
    if (hitTokens.length >= Math.min(minTokens, tokens.length)) matched.push(ruleStr);
  }
  return { hits: matched.length, matched, kind, total: list.length };
}

export function scoreBrandCompliance(content, brief = readBrief()) {
  const text = String(content || '');
  if (!text.trim()) return { score: 0, passed: true, checks: [], notes: ['No content to proof.'] };

  const checks = [];

  const doChecks = scoreAgainstList(text, brief?.doList || [], 'do');
  checks.push({ check: 'Follows DO list', ok: doChecks.hits > 0, detail: doChecks.hits ? `Matched: ${doChecks.matched.slice(0, 4).join('; ')}` : 'No explicit DO-list rules detected', weight: 2 });

  const dontChecks = scoreAgainstList(text, brief?.dontList || [], 'dont');
  const dontMatched = dontChecks.matched.slice(0, 4);
  checks.push({ check: 'Avoids DON\'T list', ok: dontChecks.hits === 0, detail: dontMatched.length ? `Potential conflict: "${dontMatched.join('"; "')}"` : 'No DON\'T-list conflicts detected', weight: 3 });

  const toneHits = scoreAgainstList(text, brief?.tones || [], 'tone');
  checks.push({ check: 'Uses brand tones', ok: toneHits.hits >= 1 || !brief?.tones?.length, detail: toneHits.hits ? `Tone clues: ${toneHits.matched.slice(0, 4).join('; ')}` : (brief?.tones?.length ? 'No tonal match detected' : 'No tones defined'), weight: 1 });

  const pillarHits = scoreAgainstList(text, brief?.pillars || [], 'pillar');
  checks.push({ check: 'Aligns to content pillars', ok: pillarHits.hits >= 1 || !brief?.pillars?.length, detail: pillarHits.hits ? `Pillars: ${pillarHits.matched.slice(0, 4).join('; ')}` : (brief?.pillars?.length ? 'No pillar match detected' : 'No pillars defined'), weight: 1 });

  const ukOk = /(UK|British|£|optimised|optimised|customised|colour|grey)/i.test(text);
  checks.push({ check: 'UK English indicators', ok: ukOk || !brief, detail: ukOk ? 'UK spellings/tone present' : 'No UK-English signals detected', weight: 1 });

  let totalWeight = 0;
  let passedWeight = 0;
  for (const c of checks) {
    totalWeight += c.weight || 1;
    if (c.ok) passedWeight += c.weight || 1;
  }
  const score = totalWeight ? Math.round((passedWeight / totalWeight) * 100) : 50;
  const passed = score >= 80;

  return { score, passed, checks, notes: passed ? 'Content is broadly on-brand.' : 'Content has notable brand-fit gaps. Must score 80+ before publishing.' };
}

function buildProofPrompt(content, reference) {
  return `You are a strict brand-compliance reviewer for pctechguyonline.com (UK custom gaming PC builder). You proof marketing content against the brand's own knowledge and previous adverts.

BRAND REFERENCE:
${reference}

MARKETING CONTENT TO PROOF:
"""
${String(content).slice(0, 4000)}
"""

Evaluate the content against the brand voice, DO/DON'T list, tones, pillars and the style of previous adverts. Respond ONLY as a JSON object:
{
  "score": <0-100 overall brand-fit score>,
  "passed": <true/false>,
  "strengths": ["<what matches the brand>"],
  "issues": ["<what conflicts with the brand>"],
  "recommendations": ["<concrete fixes to bring it back on-brand>"]
}
Be strict but fair: score 85+ for genuinely on-brand copy, below 60 if it drifts off-voice or conflicts with the DO/DON'T list.`;
}

export async function proofMarketing({ content, reference = brandProofContext(), useLLM = true }) {
  const text = String(content || '');
  if (!text.trim()) return { ok: false, score: 0, passed: false, notes: ['No content provided to proof.'] };

  const heuristic = scoreBrandCompliance(text);

  if (!useLLM) {
    return { ok: true, score: heuristic.score, passed: heuristic.passed, checks: heuristic.checks, notes: heuristic.notes, method: 'heuristic' };
  }

  try {
    const { generateText, extractJson } = await import('./llm');
    const raw = await generateText({
      system: 'You are a strict but fair brand-compliance reviewer. You proof marketing copy against a retailer brand\'s knowledge. You are decisive and specific.',
      prompt: buildProofPrompt(text, String(reference || '')),
      temperature: 0.3,
      maxTokens: 800,
    });
    const parsed = extractJson(raw);
    return {
      ok: true,
      score: typeof parsed?.score === 'number' ? parsed.score : heuristic.score,
      passed: parsed?.passed !== undefined ? !!parsed.passed : heuristic.passed,
      strengths: Array.isArray(parsed?.strengths) ? parsed.strengths : [],
      issues: Array.isArray(parsed?.issues) ? parsed.issues : [],
      recommendations: Array.isArray(parsed?.recommendations) ? parsed.recommendations : [],
      heuristicChecks: heuristic.checks,
      method: 'llm+heuristic',
    };
  } catch (err) {
    return { ok: true, score: heuristic.score, passed: heuristic.passed, checks: heuristic.checks, notes: heuristic.notes + ` (LLM proofing unavailable: ${String(err?.message || err).slice(0, 120)})`, method: 'heuristic' };
  }
}
