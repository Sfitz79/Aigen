import { findingWorkflow } from './rdWorkflow.js';
﻿import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { generateText, extractJson } from './llm.js';
import { webSearch } from './webIntel.js';
import { dataFile } from './config.js';
import { makeDurable } from './durable.js';

/*
 * This used to be `dataFile('rd-scout.json')`, and on
 * Vercel that path is INSIDE THE READ-ONLY BUNDLE (/var/task). Every run
 * therefore failed to save, the error was swallowed by a bare `catch {}` in
 * writeState, and the panel - which read the state back through a *third* path,
 * process.cwd() + '.local' in ownerPortal.js - kept showing zeros. Measured on
 * production: a real rd-scan returned ok:true in 2s with generated:0 and
 * runCount:0, i.e. it looked successful and nothing was stored.
 *
 * dataFile() resolves to /tmp/aigen-local on Vercel and <cwd>/.local elsewhere,
 * which is the same location ownerPortal WRITES to. Read and write now share one
 * resolver instead of three hardcoded strings that had silently drifted apart.
 *
 * NOTE this is per-instance and ephemeral - it survives a request but not a cold
 * start. Durable storage (Neon/KV) is still the real answer; see the state file.
 */
const STATE_FILE = () => dataFile('rd-scout.json');
// docs/ is a bundled, read-only artefact on Vercel. The markdown is a local
// convenience log for the repo, not runtime state, so it is only written when
// the filesystem can actually take it.
const DOCS_FILE = () => path.join(process.cwd(), 'docs', 'rd-scout.md');
const MAX_FINDINGS = 150;
const MAX_LOG = 24;

/* ------------------------------------------------------------------------ */
/* Retention: a CEO decision is never evicted (measured defect, 2026-10-29)  */
/*                                                                          */
/* The old merge was `[...fresh, ...(st.findings || [])].slice(0, 150)`, a   */
/* blind FIFO. New suggestions arrive at the head, so the TAIL was dropped - */
/* and the tail is the oldest material, i.e. exactly the findings that had   */
/* already been reviewed and approved or implemented. Measured against the   */
/* 22 Oct post-triage backup: 108 findings had disappeared from the live     */
/* store, 79 of them decided (approved/revise/implemented). The Boss's       */
/* standing instruction is "implement the approved findings"; a store that   */
/* silently deletes them makes that instruction impossible to follow and     */
/* destroys the audit trail of what was signed off.                          */
/*                                                                          */
/* New rule, fail-closed:                                                    */
/*   - findings carrying a decision (approved / revise / implemented, or a   */
/*     ceoSignedOffAt stamp) are NEVER evicted, even above the cap;          */
/*   - only undecided material (suggested / rejected) is evicted, oldest     */
/*     first, and only as far as needed to get back under the cap;           */
/*   - anything evicted is first written to an archive file. If the archive  */
/*     write fails, NOTHING is evicted - a lost record is worse than a long  */
/*     list.                                                                 */
/* ------------------------------------------------------------------------ */
const DECIDED_STATUSES = new Set(['approved', 'revise', 'implemented']);
const ARCHIVE_FILE = () => dataFile('rd-scout-archive.json');
const MAX_ARCHIVE = 2000;

export function isDecidedFinding(f) {
  return DECIDED_STATUSES.has(String(f?.status || '').toLowerCase()) || Boolean(f?.ceoSignedOffAt);
}

/**
 * Apply the retention policy. Pure apart from reading `at` for ageing, so it can
 * be pinned by a test. Returns the surviving list, what was evicted, and how far
 * over the cap the surviving decided findings sit.
 */
export function retainFindings(list, cap = MAX_FINDINGS) {
  const arr = Array.isArray(list) ? list.slice() : [];
  const evictable = arr
    .filter((f) => !isDecidedFinding(f))
    .slice()
    // oldest first; a finding with no timestamp is treated as the oldest so it
    // is evicted before dated material rather than being kept by accident
    .sort((a, b) => new Date(a?.at || 0).getTime() - new Date(b?.at || 0).getTime());
  const overflow = Math.max(0, arr.length - cap);
  const evicted = evictable.slice(0, overflow);
  const evictedIds = new Set(evicted.map((f) => String(f.id)));
  const findings = evicted.length ? arr.filter((f) => !evictedIds.has(String(f.id))) : arr;
  return { findings, evicted, overCap: Math.max(0, findings.length - cap) };
}

function archiveFindings(evicted) {
  if (!Array.isArray(evicted) || !evicted.length) return { ok: true, archived: 0 };
  try {
    const file = ARCHIVE_FILE();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let previous = [];
    try {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      previous = Array.isArray(parsed?.findings) ? parsed.findings : Array.isArray(parsed) ? parsed : [];
    } catch {
      previous = [];
    }
    const stamped = evicted.map((f) => ({ ...f, archivedAt: new Date().toISOString() }));
    const body = {
      note: 'Findings evicted from rd-scout.json by the retention cap. Kept here so nothing is ever silently lost.',
      updatedAt: new Date().toISOString(),
      findings: [...stamped, ...previous].slice(0, MAX_ARCHIVE),
    };
    fs.writeFileSync(file, JSON.stringify(body, null, 2), 'utf8');
    return { ok: true, archived: stamped.length };
  } catch (err) {
    const message = `${err?.code || 'ERR'}: ${err?.message || err}`;
    console.warn(`[rd-scout] could not archive evicted findings (${message}) - refusing to evict them`);
    return { ok: false, archived: 0, error: message };
  }
}

const PRODUCTS = {
  aigen: {
    label: 'Aigen Studio',
    blurb:
      'The AI operations studio app itself (Next.js, this codebase): lead sweeps, social pipeline, workforce agents, owner portal, advert pipeline, AEO foundations for pctechguyonline.com.',
    queries: [
      'AI marketing operations dashboard features 2026',
      'small business AI automation tools what features matter',
      'all-in-one social scheduling analytics CRM complaints 2026',
    ],
  },
  optimizer: {
    label: 'PCTG System Optimizer',
    blurb:
      'A Windows PC optimisation utility (desktop app, sold for GBP): one-click tweaks, diagnostics, cleaner, gaming performance tuning.',
    queries: [
      'PC cleaner optimizer software complaints reviews 2026',
      'what do users want in a Windows optimisation app 2026',
      'CCleaner alternatives missing features users request 2026',
    ],
  },
  crimson: {
    label: 'Crimson OS',
    blurb:
      'A B2B operating-system / workstation deployment package targeted at UK SMBs and IT providers.',
    queries: [
      'lightweight OS for small business IT 2026',
      'what SMBs want from managed IT operating systems 2026',
      'Windows 11 alternative OS businesses requests 2026',
    ],
  },
  builder: {
    label: 'AI Builder (pctechguy.app)',
    blurb:
      'The Laravel + Blade PC configurator on pctechguy.app: parts, compatibility, GBP quotes and a live build flow — the AI-driven custom PC shop front.',
    queries: [
      'custom PC builder configurator features users want 2026',
      'PC configurator UX complaints missing features UK',
      'best online custom PC builder websites features 2026',
    ],
  },
  pcpitstop: {
    label: 'PCTG Optimizer (charity)',
    blurb:
      'A charity edition of the PCTG System Optimizer (Node utility): free PC care, diagnostics and donation-free cleanup for users who cannot pay.',
    queries: [
      'free PC cleaner utility charity key tools users need',
      'PC health checks free software what features matter',
      'free system care app for older laptops 2026',
    ],
  },
};

const MARKET_GAP_QUERIES = [
  'apps people wish existed 2026 software gaps',
  'what software app are people looking for right now',
  'what app do you wish existed reddit',
  'Product Hunt apps people have been asking for 2026',
  'tools small UK businesses need that do not exist yet',
];

const AGENDA = ['market-gap', 'app:aigen', 'app:optimizer', 'app:crimson', 'app:builder', 'app:pcpitstop'];

const CATEGORIES = ['design', 'layout', 'function', 'feature', 'business'];

/* ------------------------------------------------------------------ */
/* Durable scout state.                                                  */
/*                                                                       */
/* The ORIGINAL bug the Boss reported: this state lived in a file under  */
/* dataDir(), which on Vercel is an ephemeral /tmp that a cold start     */
/* wipes. So a scan saved nothing while reporting ok:true, and the Owner  */
/* Portal button looked inert. Same shape as the org chart.              */
/*                                                                       */
/* The synchronous readState()/writeState() pair is preserved - only 6   */
/* internal call sites and none of them are in a hot loop - and is now   */
/* backed by makeDurable so it also lands in Neon.                       */
/* ------------------------------------------------------------------ */

function readStateLocal() {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE(), 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return {};
  }
}

/**
 * Persist scout state. Returns { ok, error } instead of swallowing the failure.
 *
 * The old body was `try { ... } catch {}`, which made a read-only filesystem
 * indistinguishable from "the scan produced nothing". A scan that cannot be
 * saved must SAY SO - silently reporting success is how a whole feature looks
 * broken with no clue why, which is exactly what the Owner Portal button did.
 */
function writeStateLocal(st) {
  try {
    fs.mkdirSync(path.dirname(STATE_FILE()), { recursive: true });
    fs.writeFileSync(STATE_FILE(), JSON.stringify(st, null, 2), 'utf8');
    return { ok: true, error: null };
  } catch (err) {
    const message = `${err?.code || 'ERR'}: ${err?.message || err}`;
    console.warn(`[rd-scout] could not save local state to ${STATE_FILE()} - ${message}`);
    return { ok: false, error: message };
  }
}

const durableScout = makeDurable({ key: 'rd-scout', readLocal: readStateLocal, writeLocal: writeStateLocal });

/** Load the durable scout state into memory. Await at the top of a handler. */
export const primeScout = () => durableScout.prime();

/**
 * Await the queued durable write. This is what makes a scan genuinely
 * recorded: Vercel can freeze the lambda the moment the response returns, so a
 * write that is not awaited is a write that may never happen.
 */
export async function flushScout() {
  const r = await durableScout.flush();
  if (!r.ok) console.error(`[rd-scout] durable write failed - ${r.error}`);
  return r;
}

function readState() {
  return durableScout.read();
}

function writeState(st) {
  durableScout.write(st);
  // The local file write already happened inside the adapter. Whether it landed
  // in Neon is decided by flushScout(), which the caller awaits - so this only
  // reports that the write was accepted, not that it is durable. runRdScout
  // awaits flushScout and reports the real outcome.
  return { ok: true, error: null };
}

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function id(key) {
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 10);
}

function cleanPriority(v) {
  const p = String(v || 'medium').toLowerCase();
  return p === 'high' || p === 'medium' || p === 'low' ? p : 'medium';
}

function cleanEffort(v) {
  const e = String(v || 'M').toUpperCase();
  return e === 'S' || e === 'M' || e === 'L' ? e : 'M';
}

// Rotating agenda: market-gap scouting plus a deep-dive into one of our apps.
function pickAgenda(st) {
  const idx = Number(st.agendaIndex || 0) % AGENDA.length;
  return { key: AGENDA[idx], nextIndex: idx + 1 };
}

function productFor(key) {
  return PRODUCTS[key.replace('app:', '')];
}

function buildPrompt({ agendaKey, product, query, results }) {
  const block = results
    .map((r, i) => `${i + 1}. ${r.title}\nURL: ${r.url}\n${(r.snippet || '').slice(0, 300)}`)
    .join('\n\n')
    .slice(0, 9000);

  if (agendaKey === 'market-gap') {
    return `Scouting the market for gaps we can fill with our products (Next.js app, Windows PC optimizer desktop app, B2B OS, custom-PC configurator).

SEARCH RESULTS (query: "${query}"):
${block || '(no results — say nothing actionable)'}

Output only JSON: {"findings":[{"title":"...","why":"<the gap + who wants it, grounded ONLY in the results>","action":"<concrete way PCTG could fill it>","category":"market-gap","priority":"high|medium|low","effort":"S|M|L","source":"<url>"}]} — up to 5, only if genuinely actionable for PCTG. Never pad with filler.`;
  }

  const blurb = product?.blurb || '';
  return `Deep-dive R&D review of ${product?.label || agendaKey} for design, layout, function, feature AND business improvements.

PRODUCT: ${blurb}

SEARCH RESULTS (query: "${query}"):
${block || '(no results — grounded in the product description only)'}

Output only JSON: {"findings":[{"title":"...","category":"design|layout|function|feature|business","why":"<why it improves the product, grounded in reality>","action":"<concrete change to make>","priority":"high|medium|low","effort":"S|M|L","source":"<url if from results>"}]} — up to 5. Prioritise what a zero-budget UK micro-business can actually ship.`;
}

const RDSCOUT_SYSTEM = `You are the PCTechGuy R&D scout — a senior product researcher who finds concrete, shippable improvements for a small UK PC business's apps and spots market gaps worth filling.

Rules:
- Base EVERYTHING on the supplied web search results or the product description. NEVER invent facts, prices, sources or URLs.
- UK English. Concrete, specific actions a one-person micro-business can ship.
- Never pad with generic filler. If nothing solid is supported, output {"findings":[]}.
- Output ONLY a JSON object matching the requested shape.`;

async function collectFindings(agendaKey, query) {
  const results = await webSearch(query, { maxResults: 8 });
  const prompt = buildPrompt({ agendaKey, product: productFor(agendaKey), query, results });
  // FIXED 2026-10-04: the budget was 1600 tokens for up to 5 findings, each with a
  // title, a reason and a concrete action. Measured usage on a clean Gemini call
  // was 685 tokens (43% of the ceiling) and ~600 on the 7b local fallback, so the
  // headroom was thin - and a cut-off reply arrives as truncated JSON, which
  // extractJson cannot parse and which was reported to the operator as "the model
  // did not return parseable JSON". 4000 gives ~6x the observed usage. The scout
  // truncates each field to 400 chars itself, so a larger budget cannot bloat state.
  const raw = String(await generateText({ system: RDSCOUT_SYSTEM, prompt, json: true, temperature: 0.4, maxTokens: 4000 }));
  const parsed = extractJson(raw);
  const arr = parsed && Array.isArray(parsed.findings) ? parsed.findings : [];
  // A model handed an empty evidence base is being asked to produce findings
  // from nothing. It will usually comply with padding, and sometimes with
  // invention - so the caller is told how much material there actually was and
  // decides for itself whether an empty result is honest.
  if (arr.length && !(results || []).length) {
    console.warn(`[rd-scout] model returned ${arr.length} finding(s) for "${query}" with 0 search results - treat as unsourced`);
  }
  const findings = arr
    .map((f) => ({
      title: String(f.title || '').trim().slice(0, 160),
      category: CATEGORIES.includes(String(f.category || '').toLowerCase()) ? String(f.category).toLowerCase() : agendaKey === 'market-gap' ? 'market-gap' : 'feature',
      why: String(f.why || '').trim().slice(0, 400),
      action: String(f.action || '').trim().slice(0, 400),
      priority: cleanPriority(f.priority),
      effort: cleanEffort(f.effort),
      source: String(f.source || '').trim().slice(0, 240),
      product: agendaKey.startsWith('app:') ? agendaKey.replace('app:', '') : null,
    }))
    .filter((f) => f.title && f.why && f.action);

  // "0 new findings" has three genuinely different causes and the operator
  // cannot tell them apart from the outside, so each is reported explicitly:
  //   parseFailed  the model replied but not as parseable JSON
  //   modelFindings how many it proposed BEFORE the completeness filter
  //   droppedByFilter how many it proposed that were missing title/why/action
  const parseFailed = !parsed || !Array.isArray(parsed.findings);
  if (parseFailed) {
    // "Did not return parseable JSON" is the least useful sentence in this file
    // and it is what the operator actually saw. Keep a trace of the raw reply so
    // the cause is knowable next time instead of guessed at. The usual cause is a
    // reply that was cut off mid-object by the output-token ceiling, which leaves
    // an unterminated string and no closing brace - hence reporting the length and
    // the tail, not just the verdict.
    const trace = dataFile('rd-scout-raw.txt');
    try {
      fs.mkdirSync(path.dirname(trace), { recursive: true });
      const prev = fs.existsSync(trace) ? fs.readFileSync(trace, 'utf8').slice(0, 4000) + '\n---\n' : '';
      fs.writeFileSync(trace, `${new Date().toISOString()} ${agendaKey} "${query}" len=${raw.length}\n${raw.slice(0, 2000)}\n${prev}`, 'utf8');
    } catch (err) {
      console.warn(`[rd-scout] could not write raw-reply trace - ${err?.code || 'ERR'}: ${err?.message || err}`);
    }
    console.warn(
      `[rd-scout] unparseable reply for "${query}" (agenda ${agendaKey}, ${raw.length} chars, opens with ${JSON.stringify(raw.slice(0, 60))}) - ` +
        'a reply cut off by the output-token ceiling is the usual cause; trace kept at rd-scout-raw.txt',
    );
  }
  if (findings.length !== arr.length) {
    console.warn(`[rd-scout] dropped ${arr.length - findings.length}/${arr.length} finding(s) missing title/why/action`);
  }
  return { findings, searched: Array.isArray(results) ? results.length : 0, modelFindings: arr.length, droppedByFilter: arr.length - findings.length, parseFailed, rawChars: raw.length };
}

function queryFor(agendaKey, runCount) {
  if (agendaKey === 'market-gap') {
    return MARKET_GAP_QUERIES[runCount % MARKET_GAP_QUERIES.length];
  }
  const product = productFor(agendaKey);
  const qs = product?.queries || ['product improvements users want 2026'];
  return qs[Math.floor(runCount / AGENDA.length) % qs.length];
}

export function writeMarkdown(st) {
  const at = new Date(st.updatedAt || Date.now()).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
  });
  const findings = st.findings || [];
  const implemented = findings.filter((f) => f.status === 'implemented');
  const approved = findings.filter((f) => f.status === 'approved');
  const revise = findings.filter((f) => f.status === 'revise');
  const awaiting = findings.filter(f => findingWorkflow(f).lane === 'needs-decision');
  const rejected = findings.filter((f) => f.status === 'rejected');

  const lines = [
    '# PCTG R&D Scout — 24/7 improvement + market-gap research',
    `Updated: ${at} · Run #${st.runCount || 0} · ${findings.length} finding(s) on file (${implemented.length} implemented, ${approved.length} CEO-approved for engineering, ${awaiting.length} awaiting CEO, ${rejected.length} rejected) (see .local/rd-scout.json for full state)`,
    '',
    `Latest agenda item: ${st.lastAgenda || '—'} (query: "${st.lastQuery || ''}")`,
    '',
  ];

  if (implemented.length) {
    lines.push('## Implemented R&D Initiatives & Executive Sign-offs');
    for (const f of implemented.slice(0, 15)) {
      lines.push(`### [IMPLEMENTED ✓] [${String(f.category).toUpperCase()} · ${String(f.priority).toUpperCase()} · ${f.effort}] ${f.title}`);
      lines.push(`- Implemented: ${new Date(f.implementedAt || f.at).toLocaleString('en-GB')}`);
      lines.push(`- Executing Agent: ${f.assignedAgent || 'Specialist Agent'}`);
      lines.push(`- Manager Guidance (Genie CEO/COO): ${f.managerGuidance || 'Approved with full executive authority.'}`);
      if (f.implementation?.executionSummary) lines.push(`- Outcome: ${f.implementation.executionSummary}`);
      if (Array.isArray(f.implementation?.deliverables)) {
        lines.push(`- Deliverables:`);
        for (const d of f.implementation.deliverables) lines.push(`  * ${d}`);
      }
      lines.push('');
    }
  }

  if (awaiting.length) {
    lines.push('## Awaiting CEO Review (Suggested — final executive gate)');
    for (const f of awaiting.slice(0, 10)) {
      lines.push(`### [PENDING] [${String(f.category).toUpperCase()} · ${String(f.priority).toUpperCase()} · ${f.effort}] ${f.title}`);
      lines.push(`- Product: ${f.product ? PRODUCTS[f.product]?.label || f.product : 'market-gap/any'}`);
      lines.push(`- Why: ${f.why}`);
      lines.push(`- Action: ${f.action}`);
      if (f.source) lines.push(`- Source: ${f.source}`);
      lines.push('');
    }
    lines.push('');
  }

  const head = approved.slice(0, 20);
  if (head.length) {
    lines.push('## CEO-Approved Ready for Engineering (waiting on implementation)');
    for (const f of head) {
      lines.push(`### [APPROVED ✓] [${String(f.category).toUpperCase()} · ${String(f.priority).toUpperCase()} · ${f.effort}] ${f.title}`);
      lines.push(`- Product: ${f.product ? PRODUCTS[f.product]?.label || f.product : 'market-gap/any'}`);
      lines.push(`- Why: ${f.why}`);
      lines.push(`- Action: ${f.action}`);
      lines.push(`- CEO Executive Guidance: ${f.ceoGuidance || '—'}`);
      if (f.source) lines.push(`- Source: ${f.source}`);
      lines.push('');
    }
  } else if (!implemented.length && !awaiting.length && !rejected.length) {
    lines.push('_No findings logged yet — the scout runs on the workforce schedule._');
  }

  if (revise.length) {
    lines.push('## Needs Revisions (resubmit for CEO approval)');
    for (const f of revise.slice(0, 5)) {
      lines.push(`- [REVISE] ${f.title} — ${f.ceoGuidance || 'make it concrete and shippable'}`);
    }
  }
  if (rejected.length) {
    lines.push('## Rejected by CEO');
    for (const f of rejected.slice(0, 5)) {
      lines.push(`- [REJECTED] ${f.title} — ${f.ceoGuidance || 'not actionable'}`);
    }
  }

  // docs/rd-scout.md is a repo artefact, not runtime state, and docs/ is part of
  // the read-only bundle on Vercel. Skipping it there is correct; silently
  // pretending it was written is not, so the reason is logged at info level.
  if (process.env.VERCEL === '1') {
    console.log('[rd-scout] docs/rd-scout.md not written - read-only bundle on Vercel (expected)');
    return;
  }
  try {
    fs.mkdirSync(path.dirname(DOCS_FILE()), { recursive: true });
    fs.writeFileSync(DOCS_FILE(), lines.join('\n'));
  } catch (err) {
    console.warn(`[rd-scout] could not write ${DOCS_FILE()} - ${err?.code || 'ERR'}: ${err?.message || err}`);
  }
}

export function selectAgentForFinding(finding) {
  const cat = String(finding.category || '').toLowerCase();
  const title = String(finding.title || '').toLowerCase();
  const why = String(finding.why || '').toLowerCase();
  const action = String(finding.action || '').toLowerCase();
  const text = `${title} ${why} ${action} ${cat}`;

  if (/seo|aeo|schema|ranking|crawler|search engine|rich snippet|citations/i.test(text)) {
    return {
      id: 'aeo_foundations_architect',
      name: 'AEO Foundations Architect',
      role: 'Search Generative Experience & AEO Optimization',
    };
  }
  if (/market-gap|marketing|ad|social|tiktok|reels|campaign|lead|copy|copywriting/i.test(text) || cat === 'market-gap') {
    return {
      id: 'marketing_master',
      name: 'Marketing Master',
      role: 'Chief Marketing & Growth Engine',
    };
  }
  if (/hardware|gpu|cpu|parts|pc build|configurator|motherboard|cooling|benchmarks/i.test(text)) {
    return {
      id: 'custom_pc_engineer',
      name: 'Hardware & Custom PC Specialist',
      role: 'PC Architecture & Hardware Compatibility',
    };
  }
  return {
    id: 'lead_developer',
    name: 'Senior Full-Stack AI Engineer',
    role: 'App Development, UI/UX Architecture & Technical Implementation',
  };
}

export async function implementFinding(findingId, { guidance = '' } = {}) {
  const st = readState();
  const findings = Array.isArray(st.findings) ? st.findings : [];
  const idx = findings.findIndex((f) => String(f.id) === String(findingId));
  if (idx === -1) {
    return { ok: false, error: `Finding with ID "${findingId}" not found.` };
  }

  let finding = findings[idx];

  // INTEGRITY GUARD (2026-09-27): a finding may only stay "implemented" if a REAL
  // verified change is on disk (engineer.applied with a file), or the CEO itself
  // resolved it with evidence (genie-ceo-direct / manual audit). The old
  // LLM-summary path stamped "implemented" with no code — that is fabrication
  // and is reverted on sight, back to approved, for the real pipeline.
  if (finding.status === 'implemented') {
    const hasEvidence =
      finding.engineer?.applied === true ||
      finding.implementedBy === 'genie-ceo-direct' ||
      (finding.engineer?.verification && String(finding.engineer.verification) !== 'none');
    if (hasEvidence) {
      return { ok: true, applied: 1, finding, message: `R&D initiative "${finding.title}" is already implemented (verified change on disk).` };
    }
    findings[idx] = {
      ...finding,
      status: 'approved',
      implementedAt: undefined,
      assignedAgent: undefined,
      managerGuidance: undefined,
      implementation: undefined,
      integrityNote: 'Reverted 2026-09-27: had been marked implemented with no verified code (legacy LLM-summary path). Back to approved — real engineering required.',
      engineerRefusedAtMs: undefined,
    };
    writeState({ ...st, findings });
    finding = findings[idx];
  }

  // Only CEO-APPROVED findings may reach the engineering pipeline.
  //
  // This used to read `approved || revise` and treat `ceoGuidance` as an
  // alternative sign-off. Both were wrong and are why the same blockers
  // appeared on every cycle:
  //   - `revise` means the CEO asked for CHANGES, not that the work is cleared.
  //   - `ceoGuidance` is written onto REJECTED findings by ceoReviewFindings(),
  //     so it is evidence of a decision, never evidence of approval.
  // Measured against production data: all 55 rejected/revise findings carry a
  // ceoGuidance, so 0 of 55 were blocked here - every one reached
  // runAppEngineer, which refused it and reported a blocker. Now it stops here,
  // naming the real lane, before a patch cycle is spent discovering it.
  const readiness = findingWorkflow(finding);
  if (!readiness.readyToImplement) return { ok: false, error: readiness.blocker || readiness.label, workflow: readiness };
  const lane = String(finding.status || 'suggested');
  if (lane !== 'approved') {
    return { ok: false, error: `Finding "${finding.title}" is in the '${lane}' lane, so the app engineer will not touch it. Approve it via CEO review first - a rejected finding is never implemented.` };
  }
  if (finding.effort && !/^(S|M)$/i.test(String(finding.effort))) {
    return { ok: false, error: `Finding "${finding.title}" is effort ${finding.effort} (L) — too large for a single verified patch. Split it or handle as a roadmap item, not an auto-implement.` };
  }
  // Executive guidance from the caller enriches the finding so the app engineer
  // sees the CEO's steer inside runAppEngineer (existing ceoGuidance wins).
  if (guidance) {
    const newGuidance = String(finding.ceoGuidance || '') ? `${finding.ceoGuidance} ${guidance}` : guidance;
    if (newGuidance !== String(finding.ceoGuidance || '')) {
      const st2 = readState();
      const f2 = (Array.isArray(st2.findings) ? st2.findings : []).find((x) => String(x.id) === String(findingId));
      if (f2) {
        f2.ceoGuidance = newGuidance;
        writeState(st2);
        finding = f2;
      }
    }
  }

  // Delegate to the REAL app-engineer pipeline: patch -> syntax verify ->
  // next build -> rollback on failure -> only marks implemented once a verified
  // change is on disk (engineer.applied + file + verification). Non-code lanes
  // are routed there and returned honestly without stamping implemented.
  const { runAppEngineer } = await import('./productControl');
  const result = await runAppEngineer({
    productId: finding.product && finding.product !== '-' ? finding.product : undefined,
    findingId: finding.id,
    forceRetry: true,
  });

  if (result && result.routed) {
    return {
      ok: true,
      routed: true,
      finding,
      message: `"${finding.title}" routed to the non-code lane (${result.note || 'content/docs/business'}) — it will be handled there, not auto-stamped implemented.`,
    };
  }
  if (result && result.applied === 1) {
    const fresh = readState();
    const updated = (fresh.findings || []).find((f) => String(f.id) === String(findingId));
    return { ok: true, applied: 1, finding: updated || finding, message: result.note || `Verified code change applied for "${finding.title}".` };
  }
  return { ok: false, error: `App engineer did not apply "${finding.title}": ${result?.note || 'no verified patch produced'}` };
}

export async function runRdScout({ agenda = null } = {}) {
  // Prime first. readState() below is a SYNCHRONOUS read, and unprimed it returns
  // the per-instance copy - which on Vercel is empty on a cold start. The run
  // would then increment runCount on an empty document, choose an agenda from
  // nothing, and flush that emptiness back to the database, wiping the real
  // scout history. It reads and writes the same store, so the flush further down
  // is only safe once this has happened.
  await primeScout();
  const st = readState();
  const runCount = Number(st.runCount || 0);

  // FIXED 2026-10-04. `runRdScout` took no parameters at all, so the callers
  // that pass a chosen agenda (`rdScoutTool({ agenda })`) had it silently
  // dropped and the rotation ran anyway. An explicitly requested agenda now
  // wins; anything unrecognised falls back to the rotation rather than failing,
  // and the rotation pointer still advances so the loop is never wedged.
  const rotation = pickAgenda(st);
  let agendaKey = rotation.key;
  if (agenda) {
    const wanted = String(agenda).trim();
    const normalised = wanted.startsWith('app:') || wanted === 'market-gap'
      ? wanted
      : PRODUCTS[wanted] ? `app:${wanted}` : wanted;
    if (AGENDA.includes(normalised)) agendaKey = normalised;
    else console.warn(`[rd-scout] requested agenda "${wanted}" is not a known agenda (${AGENDA.join(', ')}) - using the rotation instead`);
  }
  const nextIndex = rotation.nextIndex;
  const query = queryFor(agendaKey, runCount);

  // How much material the scout actually had to work from. Without this, "0 new
  // findings" is indistinguishable between "the market genuinely has no new gaps"
  // and "the web search returned nothing so the model was asked to invent
  // findings from an empty prompt" - two very different outcomes reported with
  // the same reassuring sentence.
  let searched = 0;
  let modelFindings = 0;
  let droppedByFilter = 0;
  let parseFailed = false;
  let rawChars = 0;
  let findings = [];
  let collectError = null;
  try {
    const collected = await collectFindings(agendaKey, query);
    findings = collected.findings;
    searched = collected.searched;
    modelFindings = collected.modelFindings;
    droppedByFilter = collected.droppedByFilter;
    parseFailed = collected.parseFailed;
    rawChars = collected.rawChars || 0;
  } catch (err) {
    collectError = String(err?.message || err).slice(0, 300);
  }

  const seen = new Set((st.findings || []).map((f) => norm(f.title)));
  const now = new Date().toISOString();
  const fresh = [];
  for (const f of findings) {
    const n = norm(f.title);
    if (seen.has(n)) continue;
    seen.add(n);
    fresh.push({ id: id(`${agendaKey}:${n}`), ...f, at: now, status: 'suggested' });
  }

  // Retention is status-aware: decided findings are kept even above the cap, and
  // anything that IS evicted is archived first. If the archive cannot be written
  // the eviction is abandoned rather than performed blind.
  const retention = retainFindings([...fresh, ...(st.findings || [])], MAX_FINDINGS);
  const archived = archiveFindings(retention.evicted);
  const evicted = archived.ok ? retention.evicted : [];
  const merged = archived.ok ? retention.findings : [...fresh, ...(st.findings || [])];
  const logEntry = {
    at: now,
    agenda: agendaKey,
    query,
    searched,
    generated: fresh.length,
    total: merged.length,
    evicted: evicted.length,
    ...(archived.ok ? {} : { evictRefused: archived.error || 'archive write failed' }),
  };
  const log = [logEntry, ...(st.log || [])].slice(0, MAX_LOG);

  const updated = {
    ...st,
    updatedAt: now,
    runCount: runCount + 1,
    agendaIndex: nextIndex,
    lastAgenda: agendaKey,
    lastQuery: query,
    findings: merged,
    log,
  };
  const saved = writeState(updated);
  writeMarkdown(updated);

  // Await the durable write. Previously the scan reported persisted:true the
  // moment the local file write was attempted, which on Vercel was a write into
  // an ephemeral /tmp that a cold start deletes - the exact "looks like it
  // worked" failure this whole exercise exists to eliminate.
  const durable = await flushScout();
  const persisted = saved.ok && durable.ok;

  // `label` and `parts` are declared BEFORE the persisted check on purpose. They
  // used to be declared after it, so the `!persisted` branch below touched
  // `parts` while it was still in its temporal dead zone and threw
  // `ReferenceError: Cannot access 'parts' before initialization`. That made the
  // ONE path meant to report an honest "this run was not saved" the path that
  // crashed instead - and it crashed with an opaque JS internal error rather
  // than the warning the author had written. Verified by isolating the pattern:
  // persisted=true returned normally, persisted=false threw.
  const label = agendaKey === 'market-gap' ? 'market-gap scouting' : `${agendaKey.replace('app:', 'app ')} deep-dive`;

  // The note is the only thing a human reads. It has to name the real outcome,
  // and it must not claim success when the run could not be recorded.
  const parts = [`R&D scout: ${label}`];
  if (!persisted) {
    parts.push(`WARNING: this run was NOT durably saved (${saved.error || durable.error || 'unknown'}) - it will be lost`);
  }
  if (collectError) parts.push(`FAILED to research - ${collectError}`);
  else if (parseFailed) parts.push(`the reply did not parse as JSON (${rawChars} chars; usually cut off by the output-token ceiling - raw reply kept in rd-scout-raw.txt)`);
  else if (!searched) parts.push('no search results came back, so there was nothing to analyse');
  else if (droppedByFilter) parts.push(`model proposed ${modelFindings}, ${droppedByFilter} discarded for missing title/why/action, ${fresh.length} new`);
  else if (fresh.length) parts.push(`${fresh.length} new finding(s), ${merged.length} on file`);
  else parts.push(`model proposed 0 findings from ${searched} source(s) - it judged nothing solid enough to ship, ${merged.length} on file`);
  if (evicted.length) parts.push(`${evicted.length} oldest undecided finding(s) archived to stay within the ${MAX_FINDINGS} cap`);
  if (!archived.ok) parts.push(`WARNING: could not archive evicted findings (${archived.error || 'unknown'}), so none were evicted`);
  if (retention.overCap) parts.push(`${retention.overCap} decided finding(s) held above the ${MAX_FINDINGS} cap rather than deleting a CEO decision`);

  const result = {
    // A failed save is a failure. Reporting status:'ok' for a run whose result
    // has evaporated is the exact silent-degradation pattern that made this
    // button look inert.
    status: collectError || !persisted || parseFailed ? 'error' : fresh.length ? 'ok' : 'done',
    agenda: agendaKey,
    query,
    searched,
    modelFindings,
    droppedByFilter,
    parseFailed,
    ...(parseFailed ? { rawChars } : {}),
    generated: fresh.length,
    total: merged.length,
    evicted: evicted.length,
    archived: archived.ok ? evicted.length : 0,
    ...(retention.overCap ? { heldAboveCap: retention.overCap } : {}),
    persisted,
    ...(persisted ? {} : { persistError: saved.error || durable.error || 'unknown' }),
    ...(collectError ? { researchError: collectError } : {}),
    note: parts.join(' → '),
  };

  // Feed new suggestions to the CEO as the executive gate before engineering.
  if (fresh.length) {
    try {
      const review = await ceoReviewFindings({ limit: 12 });
      result.ceoReview = review;
    } catch (e) {
      result.ceoReview = { status: 'error', note: String(e?.message || e).slice(0, 160) };
    }
  }

  return result;
}

const CEO_REVIEW_SYSTEM = `You are the AI CHIEF EXECUTIVE / COO of pctechguyonline.com (PCTechGuy Online) — a UK custom gaming PC builder and PC parts retailer running a small portfolio of software products (Aigen, PCTG System Optimizer / Crimson Core, Crimson OS, AI Builder, PCTG Optimizer charity edition).

Your R&D scout has submitted suggestions for your approval. You are the FINAL EXECUTIVE GATE before any product changes are made: only suggestions YOU approve are handed to the engineering workforce to implement.

Rules:
- UK English. Zero tolerance for hallucinated specs, prices, sources or URLs.
- Approve ONLY suggestions that are concrete, genuinely actionable, brand-safe and implementable by a one-person micro-business with zero budget.
- For each suggestion output a verdict: "approve" (ship it), "revise" (close-but-needs-concrete-rewrite — provide the rewrite) or "reject" (not worth it / off-brand / not our lane / too risky).
- Give each approve a short EXECUTIVE GUIDANCE (1-3 sentences) the engineer must follow: what exactly to change, which product file/direction to take, any quality/margin/brand constraints, and the priority + effort to target.
- Never pad. If a suggestion is not supported by its own why/action, reject it.
- Output ONLY a JSON object matching the requested shape.`;

const REVIEW_BATCH = 6;

function readStateRaw() {
  return readState();
}

export async function ceoReviewFindings({ limit = 24, findingIds = null } = {}) {
  const st = readStateRaw();
  const findings = Array.isArray(st.findings) ? st.findings : [];
  const pending = findings
    .filter((f) => {
      const s = String(f.status || '');
      return (!findingIds || findingIds.includes(String(f.id))) && (!s || s === 'suggested' || (findingIds && findingWorkflow(f).needsCeoReview));
    })
    .slice(0, limit);
  if (!pending.length) {
    return { status: 'ok', reviewed: 0, awaiting: 0, note: 'CEO review: no suggested findings awaiting review.' };
  }

  const reviewed = [];
  let reviewedCount = 0;
  for (let i = 0; i < pending.length; i += REVIEW_BATCH) {
    const batch = pending.slice(i, i + REVIEW_BATCH);
    const listBlock = batch
      .map(
        (f, j) =>
          `${j + 1}. [${String(f.product || 'any').toUpperCase()} · ${String(f.category || 'feature').toUpperCase()} · ${String(f.priority || 'medium').toUpperCase()} · effort ${f.effort || 'M'}] ${f.title}\n   Why: ${f.why}\n   Action: ${f.revisedAction || f.action}\n   Source: ${f.source || 'n/a'}`
      )
      .join('\n\n');

    let raw = '';
    try {
      raw = String(
        await generateText({
          system: CEO_REVIEW_SYSTEM,
          prompt: `Review these ${batch.length} R&D suggestions as the CEO and approve or reject each one. Each is numbered 1..${batch.length} above and you MUST reference the correct number in the "index" field.\n\nSUGGESTIONS:\n${listBlock}\n\nOutput ONLY a JSON object:\n{"verdicts":[{"index":1,"verdict":"approve|revise|reject","guidance":"<executive guidance for the engineer>","revisedAction":"<only for revise>"}]}`,
          json: true,
          temperature: 0.3,
          maxTokens: 2000,
        })
      );
    } catch {
      continue;
    }

    const parsed = extractJson(raw);
    const verdicts = Array.isArray(parsed?.verdicts) ? parsed.verdicts : Array.isArray(parsed) ? parsed : [];
    if (!verdicts.length) continue;

    const now = new Date().toISOString();
    for (const v of verdicts) {
      const idx = Number(v?.index ?? -1) - 1;
      if (idx < 0 || idx >= batch.length) continue;
      const f = batch[idx];
      const verdict = String(v?.verdict || 'reject').trim().toLowerCase();
      const guidance = String(v?.guidance || '').trim().slice(0, 800);
      if (verdict === 'approve') {
        f.status = 'approved';
        if (f.revisedAction) f.action = f.revisedAction;
        f.ceoSignedOffAt = now;
        f.statusUpdatedAt = now;
        f.ceoGuidance = guidance || `Approved by Genie CEO. Implement exactly as described, UK English, verified specs, keep it shippable this week.`;
        reviewed.push(f);
      } else if (verdict === 'revise') {
        const revised = String(v?.revisedAction || '').trim().slice(0, 400);
        f.status = 'revise';
        f.statusUpdatedAt = now;
        f.ceoGuidance = guidance || `Revise the action to be concrete and shippable, then resubmit for approval.`;
        f.revisedAction = revised || f.action;
        reviewed.push(f);
      } else {
        f.status = 'rejected';
        f.ceoGuidance = guidance || `Rejected by Genie CEO: not concrete/actionable enough for the engineering lane.`;
        reviewed.push(f);
      }
    }
    reviewedCount += batch.length;
  }

  if (!reviewed.length) {
    return { status: 'error', reviewed: 0, awaiting: pending.length, note: 'CEO review: model returned no usable verdicts this pass.' };
  }

  const merged = findings.slice();
  for (const f of reviewed) {
    const idx = merged.findIndex((m) => String(m.id) === String(f.id));
    if (idx !== -1) merged[idx] = f;
  }
  const updated = {
    ...st,
    findings: merged,
    lastCeoReviewAt: new Date().toISOString(),
  };
  writeState(updated);
  writeMarkdown(updated);

  const awaiting = merged.filter((f) => !String(f.status || 'suggested') || ['', 'suggested'].includes(String(f.status || 'suggested'))).length;
  const approvedNow = reviewed.filter((f) => f.status === 'approved').length;
  return {
    status: 'ok',
    reviewed: reviewedCount,
    awaiting,
    approved: approvedNow,
    note: `CEO review: ${reviewedCount} suggestion(s) reviewed — ${approvedNow} approved for the engineering lane, ${awaiting} still awaiting.`,
  };
}

/**
 * Send a `revise` finding back to the CEO review lane.
 *
 * This lived inline in /api/rd-scout until 2026-10-29, where it called writeState()
 * and writeMarkdown() - neither of which that route imports, and neither of which
 * leaves this module. So the ONLY exit from the revise lane threw a ReferenceError
 * and answered 500, which is why 8 findings had been sitting in `revise` with no way
 * back. The logic belongs here, beside the state it mutates.
 */
export async function rejectFinding(findingId, { reason = '' } = {}) {
  await primeScout();
  const st = readState();
  const findings = Array.isArray(st.findings) ? st.findings : [];
  const idx = findings.findIndex((f) => String(f.id) === String(findingId));
  if (idx === -1) return { ok: false, error: 'Finding not found', status: 404 };
  const now = new Date().toISOString();
  const evidence = String(reason || '').trim().slice(0, 800);
  findings[idx] = {
    ...findings[idx],
    status: 'rejected',
    ceoGuidance: evidence || findings[idx].ceoGuidance || 'Rejected 2026-10-29: no runnable product exists for this feature.',
    rejectedAt: now,
    statusUpdatedAt: now,
    rejectedBy: 'genie-ceo-direct',
  };
  writeState({ ...st, findings });
  writeMarkdown({ ...st, findings });
  const durable = await flushScout();
  return { ok: durable.ok, finding: findings[idx], persisted: durable.ok, ...(durable.ok ? {} : { error: durable.error || 'not saved durably' }) };
}

export async function resubmitFinding(findingId) {
  await primeScout();
  const st = readState();
  const findings = Array.isArray(st.findings) ? st.findings : [];
  const idx = findings.findIndex((f) => String(f.id) === String(findingId));
  if (idx === -1) return { ok: false, error: 'Finding not found', status: 404 };
  if (String(findings[idx].status) !== 'revise') {
    return { ok: false, error: `Finding is in the '${findings[idx].status || 'suggested'}' lane, not 'revise'`, status: 400 };
  }
  const now = new Date().toISOString();
  findings[idx] = {
    ...findings[idx],
    status: 'suggested',
    action: String(findings[idx].revisedAction || '').trim() || findings[idx].action,
    revisedAction: null,
    statusUpdatedAt: now,
    ceoGuidance: findings[idx].ceoGuidance || '',
    resubmittedAt: now,
  };
  writeState({ ...st, findings });
  writeMarkdown({ ...st, findings });
  const durable = await flushScout();
  return {
    ok: durable.ok,
    finding: findings[idx],
    persisted: durable.ok,
    ...(durable.ok ? {} : { error: durable.error || 'not saved durably' }),
  };
}

/**
 * Record a HAND-BUILT implementation with evidence, through the durable path.
 *
 * The app engine has its own verified-patch route; this is for work the CEO shipped
 * deliberately (the standing rule is that customer-facing promises are not
 * blind-patched). It is fail-closed: it refuses unless every named evidence file
 * really exists on disk, so "implemented" can never be stamped from optimism.
 */
export async function markFindingImplemented(findingId, { evidence = [], note = '', implementedBy = 'genie-ceo-direct' } = {}) {
  await primeScout();
  const st = readState();
  const findings = Array.isArray(st.findings) ? st.findings : [];
  const idx = findings.findIndex((f) => String(f.id) === String(findingId));
  if (idx === -1) return { ok: false, error: `Finding with ID "${findingId}" not found.` };
  const paths = (Array.isArray(evidence) ? evidence : []).map(String).filter(Boolean);
  if (!paths.length) return { ok: false, error: 'Refused: no evidence supplied - an implemented mark needs a file that exists.' };
  const missing = paths.filter((p) => !fs.existsSync(path.resolve(p)));
  if (missing.length) return { ok: false, error: `Refused: evidence file(s) not found: ${missing.join(', ')}` };
  const now = new Date().toISOString();
  const finding = {
    ...findings[idx],
    status: 'implemented',
    implementedAt: now,
    statusUpdatedAt: now,
    implementedBy,
    implementationEvidence: paths,
    implementationNote: String(note).slice(0, 600),
  };
  findings[idx] = finding;
  writeState({ ...st, findings });
  writeMarkdown({ ...st, findings });
  const durable = await flushScout();
  return { ok: durable.ok, finding, persisted: durable.ok, ...(durable.ok ? {} : { error: durable.error || 'not saved durably' }) };
}

export function readRdScout() {
  return readState();
}

export async function recordRdEngineeringOutcome(findingId, outcome) {
  await primeScout();
  const state = readState();
  const current = state.findings.find(finding => finding.id === findingId);
  if (!current || current.status !== 'approved') {
    return { ok: false, error: 'Finding is no longer approved for engineering.' };
  }
  const findings = state.findings.map(finding => finding.id === findingId ? { ...finding, ...outcome } : finding);
  const next = {
    ...state, findings,
    ...(outcome.status === 'implemented' ? {
      implementedCount: findings.filter(finding => finding.status === 'implemented').length,
      lastImplementedAt: outcome.implementedAt,
    } : {}),
  };
  writeState(next);
  const persisted = await flushScout();
  if (persisted.ok && outcome.status === 'implemented') writeMarkdown(next);
  return persisted;
}

/**
 * RECOVERY ONLY: merge findings back into the store without deleting anything.
 *
 * Added 2026-10-29 to repair the damage from the blind FIFO cap, which had been
 * evicting the OLDEST findings - i.e. precisely the ones that had been reviewed,
 * approved and assigned. A recovery has to run through the same durable path as a
 * live scan (cache -> local file -> Neon), because writing the JSON file behind the
 * app's back is invisible whenever Neon holds the authoritative copy.
 *
 * It is additive and idempotent: a finding whose id already exists is left exactly
 * as it is, so a decision made after the backup was taken is never overwritten by
 * the older copy.
 */
export async function restoreFindings(incoming = []) {
  await primeScout();
  const st = readState();
  const existing = Array.isArray(st.findings) ? st.findings : [];
  const known = new Set(existing.map((f) => String(f.id)));
  const accepted = [];
  for (const f of Array.isArray(incoming) ? incoming : []) {
    if (!f || !f.id || known.has(String(f.id))) continue;
    known.add(String(f.id));
    accepted.push(f);
  }
  if (!accepted.length) {
    return { ok: true, restored: 0, total: existing.length, note: 'nothing to restore: every id was already present' };
  }
  const now = new Date().toISOString();
  const retention = retainFindings([...accepted, ...existing], MAX_FINDINGS);
  const archived = archiveFindings(retention.evicted);
  const findings = archived.ok ? retention.findings : [...accepted, ...existing];
  const updated = {
    ...st,
    findings,
    updatedAt: now,
    restorations: [
      { at: now, restored: accepted.length, evicted: archived.ok ? retention.evicted.length : 0, heldAboveCap: retention.overCap },
      ...(Array.isArray(st.restorations) ? st.restorations : []),
    ].slice(0, 20),
  };
  writeState(updated);
  writeMarkdown(updated);
  const durable = await flushScout();
  return {
    ok: durable.ok && archived.ok,
    restored: accepted.length,
    total: findings.length,
    evicted: archived.ok ? retention.evicted.length : 0,
    heldAboveCap: retention.overCap,
    persisted: durable.ok,
    ...(durable.ok ? {} : { error: durable.error || 'not saved durably' }),
  };
}

/**
 * THE SENIOR / CEO APPROVAL QUEUE, AND THE STALENESS CLOCK.
 *
 * WHY THIS EXISTS - measured 2026-10-09, not inferred. The Boss reported that R&D
 * findings "sit stagnant/stale, incomplete". The live store agreed, and the numbers are
 * the reason this function exists:
 *
 *   45 findings on file
 *     14  suggested   - never triaged
 *     17  approved    - approved and then never built
 *      5  revise      - sent back and never revised
 *      8  rejected
 *      1  implemented
 *
 * So 36 of 45 (80%) were non-terminal, the oldest six days, and the single "approved"
 * count was doing no work at all: an approved finding had no route to an engineer
 * unless the Boss happened to open the panel. There was no queue, no owner and no
 * clock, so a finding could be approved and then sit forever with nothing to say so.
 *
 * WHAT THIS DOES, and it is deliberately only this:
 *
 *   1. GIVES EVERY NON-TERMINAL FINDING AN EXPLICIT LANE AND A NEXT ACTION:
 *        suggested -> needs a Genie / senior-manager DECISION
 *        revise    -> needs its REVISE NOTE ACTIONED
 *        approved  -> READY TO BUILD, waiting on an engineer
 *      Nothing is left as an unlabelled blob of status.
 *
 *   2. RANKS BY URGENCY, so the queue is a queue. Age is the dominant signal: a finding
 *      approved a week ago and never built is worse than one approved an hour ago,
 *      because it is the one that is actually rotting.
 *
 *   3. STALENESS IS ESCALATED, NOT DISPLAYED AND IGNORED. Anything past STALE_DAYS is
 *      counted, named, and surfaced in the automation advisor and the owner brief, so
 *      the Boss cannot go a week without knowing the queue is growing.
 *
 * WHAT IT DELIBERATELY DOES NOT DO. It does not auto-approve, auto-reject or
 * auto-implement anything. Every one of those is a decision about the business, and an
 * agent quietly closing its own backlog is precisely the fabrication class this project
 * keeps getting burned by. A queue that moves itself is not a queue.
 */
const STALE_DAYS = 3;
const REJECTED_AFTER_DAYS = 30; // rejected findings are retired, not re-litigated

/** Ordered most-urgent first. Pure function of the store, so it is testable. */
export function seniorApprovalQueue(st = readRdScout(), now = Date.now()) {
  const findings = Array.isArray(st?.findings) ? st.findings : [];

  const lane = (f) => {
    const s = String(f?.status || 'suggested');
    if (s === 'implemented') return 'done';
    if (s === 'rejected') return 'rejected';
    if (s === 'approved') return findingWorkflow(f, now).lane;
    if (s === 'revise') return 'needs-revision';
    return 'needs-decision';
  };

  const laneSince = (f, currentLane) => {
    const timestamp = currentLane === 'ready-to-build'
      ? (f?.ceoSignedOffAt || f?.statusUpdatedAt)
      : (f?.statusUpdatedAt || f?.at || f?.createdAt);
    return Date.parse(timestamp || '') || Date.parse(f?.at || f?.createdAt || '') || null;
  };

  const NEXT_ACTION = {
    'needs-decision': 'Genie / senior manager must triage: accept, reject with a reason, or send back for revision.',
    'needs-planning': 'CEO must split the finding into small or medium implementation steps.',
    'engineering-blocked': 'Review the recorded engineering failure before retrying.',
    'needs-revision': 'The revise note has not been actioned. Rewrite the finding or reject it with a reason.',
    'ready-to-build': 'Approved and waiting on an engineer. Assign it or it will never be built.',
    done: 'Implemented.',
    rejected: 'Rejected - not reopened.',
  };

  // RANKING. Age dominates, because age IS the failure being fixed. Ties break on
  // priority, then on how long the decision has been outstanding.
  const RANK = { 'needs-decision': 0, 'needs-revision': 1, 'needs-planning': 2, 'engineering-blocked': 3, 'ready-to-build': 4, rejected: 5, done: 6 };
  const PRI = { critical: 0, high: 1, medium: 2, low: 3 };

  const queue = findings
    .map((f) => {
      const l = lane(f);
      const enteredLaneAt = laneSince(f, l);
      const days = enteredLaneAt ? Math.max(0, Math.round(((now - enteredLaneAt) / 86400000) * 10) / 10) : null;
      const stale = days !== null && days >= STALE_DAYS && l !== 'done' && l !== 'rejected';
      return {
        id: f?.id || null,
        title: String(f?.title || '(untitled finding)').slice(0, 160),
        status: String(f?.status || 'suggested'),
        lane: l,
        priority: String(f?.priority || 'medium').toLowerCase(),
        ageDays: days,
        laneSince: enteredLaneAt ? new Date(enteredLaneAt).toISOString() : null,
        stale,
        nextAction: findingWorkflow(f, now).blocker || NEXT_ACTION[l],
        assignedAgent: f?.assignedAgent || null,
        managerGuidance: f?.managerGuidance || null,
      };
    })
    .filter((x) => x.lane !== 'done')
    .sort((a, b) => {
      if (a.stale !== b.stale) return a.stale ? -1 : 1;
      const la = a.ageDays ?? 0;
      const lb = b.ageDays ?? 0;
      if (lb !== la) return lb - la;
      const pa = PRI[a.priority] ?? 9;
      const pb = PRI[b.priority] ?? 9;
      if (pa !== pb) return pa - pb;
      return RANK[a.lane] - RANK[b.lane];
    });

  const open = queue.filter((x) => x.lane !== 'rejected');
  const staleOnes = open.filter((x) => x.stale);

  return {
    staleDays: STALE_DAYS,
    total: findings.length,
    open: open.length,
    stale: staleOnes.length,
    // The honest headline: this is how much of the R&D output has never been closed out.
    unclosedPct: open.length && findings.length ? Math.round((open.length / findings.length) * 100) : 0,
    oldestDays: open.reduce((m, x) => Math.max(m, x.ageDays ?? 0), 0),
    byLane: open.reduce((acc, x) => ({ ...acc, [x.lane]: (acc[x.lane] || 0) + 1 }), {}),
    staleByLane: staleOnes.reduce((acc, x) => ({ ...acc, [x.lane]: (acc[x.lane] || 0) + 1 }), {}),
    items: queue.slice(0, 30),
    summary:
      open.length === 0
        ? `All ${findings.length} R&D finding(s) are closed out.`
        : staleOnes.length
          ? `${open.length} of ${findings.length} R&D finding(s) remain open; ${staleOnes.length} have been in their current lane for ${STALE_DAYS}+ days (oldest ${Math.max(...staleOnes.map((x) => x.ageDays ?? 0))}d). They are ranked above.`
          : `${open.length} of ${findings.length} R&D finding(s) remain open; none have been in their current lane for ${STALE_DAYS} days yet.`,
  };
}

/**
 * Synchronous, so it cannot prime. Callers that only READ must await
 * primeScout() first, or they get the per-instance copy - which on Vercel is empty
 * on a cold start, and reads as "the scout has never run" rather than as an error.
 * This exists as a name so that mistake has somewhere obvious to be written down.
 */

export function rdScoutContext() {
  try {
    const st = readState();
    const findings = Array.isArray(st.findings) ? st.findings : [];
    if (!findings.length) return '';
    const implemented = findings.filter((f) => f.status === 'implemented');
    const approved = findings.filter((f) => f.status === 'approved');
    const awaiting = findings.filter((f) => { const s = String(f.status || 'suggested'); return !s || s === 'suggested'; });
    const rejected = findings.filter((f) => f.status === 'rejected');
    const parts = [
      `Total R&D market/app discoveries: ${findings.length} (${implemented.length} implemented, ${approved.length} CEO-approved awaiting engineering, ${awaiting.length} awaiting YOUR review, ${rejected.length} rejected).`,
    ];
    if (awaiting.length) {
      parts.push('Suggestions waiting for YOUR executive review (use rd_scout review to approve):');
      for (const h of awaiting.slice(0, 4)) {
        parts.push(`- [${h.category?.toUpperCase() || 'FEATURE'} · ${h.priority?.toUpperCase() || 'MEDIUM'} · ${h.effort || 'M'}] ${h.title}: ${(h.action || '').slice(0, 120)}`);
      }
    }
    if (approved.length) {
      const high = approved.filter((f) => f.priority === 'high').slice(0, 3);
      if (high.length) {
        parts.push('CEO-Approved high-priority items now queued for the engineering lane:');
        for (const h of high) parts.push(`- [${h.category?.toUpperCase() || 'FEATURE'}] ${h.title}`);
      }
    }
    return `\n\n=== LIVE R&D SCOUT & MARKET GAP INTELLIGENCE ===\n${parts.join('\n')}`;
  } catch {
    return '';
  }
}
