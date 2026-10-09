import fs from 'node:fs';
import path from 'node:path';
import { generateText, extractJson } from './llm.js';
import { appHealth } from './genieTools.js';
import { readState, writeState, isSafePatchTarget, autoApply } from './pcpitstop.js';
import { readPrices } from './suppliers.js';
import { readCompetitorItems } from './competitor.js';
import { readMarket } from './market.js';
import { readSchedule } from './schedule.js';
import { readRaw } from './knowledge.js';
import { leadsSummary } from './leads.js';
import { CONFIG } from './config.js';

const REVIEW_CATEGORIES = ['functionality', 'performance', 'usability', 'navigation'];

const SKIP_NAMES = new Set(['node_modules', '.next', '.git', '.local', 'out', 'dist', '.vercel', '__pycache__', 'cache']);

function sourceFileList() {
  const roots = [path.join(process.cwd(), 'src'), path.join(process.cwd(), 'scripts'), path.join(process.cwd(), 'public', 'content')];
  const out = ['README.md'];
  const walk = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (SKIP_NAMES.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|mjs|ts|tsx|jsx|json|md|ps1|css)$/.test(e.name)) out.push(path.relative(process.cwd(), p));
    }
  };
  for (const root of roots) walk(root);
  return out;
}

function appRoutes() {
  const appDir = path.join(process.cwd(), 'src', 'app');
  const routes = [];
  const walk = (dir, prefix) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, `${prefix}/${e.name}`);
      else if (/^page\.(js|jsx|ts|tsx|md|mdx)$/.test(e.name)) {
        const clean = prefix.replace(/^\/src\/app/, '') || '/';
        const route = clean.replace(/\[([^\]]+)\]/g, ':$1');
        let layout = false;
        try {
          layout = fs.existsSync(path.join(dir, 'layout.js')) || fs.existsSync(path.join(dir, 'layout.jsx')) || fs.existsSync(path.join(dir, 'layout.tsx'));
        } catch {}
        routes.push({ route: route || '/', layout, file: path.relative(process.cwd(), p) });
      }
    }
  };
  walk(appDir, '/src/app');
  return routes.sort((a, b) => String(a.route).localeCompare(String(b.route)));
}

function perfSignals() {
  const signals = { bigFiles: [], totalSrcBytes: 0, totalPublicBytes: 0, assetDirs: {} };
  const srcRoot = path.join(process.cwd(), 'src');
  const walk = (dir, max, acc, srcOnly) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (SKIP_NAMES.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, max, acc, srcOnly);
      else if (e.isFile()) {
        try {
          const st = fs.statSync(p);
          acc.push({ rel: path.relative(process.cwd(), p).replace(/\\/g, '/'), bytes: st.size });
        } catch {}
      }
    }
  };
  const srcAcc = [];
  walk(srcRoot, 800, srcAcc, true);
  signals.totalSrcBytes = srcAcc.reduce((s, f) => s + f.bytes, 0);
  const candidates = [...srcAcc].filter((f) => /\.(js|jsx|ts|tsx|css)$/.test(f.rel));
  candidates.sort((a, b) => b.bytes - a.bytes);
  signals.bigFiles = candidates.slice(0, 10);
  const assetDirs = ['public/generated', 'public/uploads', 'public/adverts', 'public/content', 'public/seo', 'public/catalog', 'public/schedule', 'public/leads', 'public/suppliers'];
  const dirBytes = {};
  let totalPublic = 0;
  for (const d of assetDirs) {
    const full = path.join(process.cwd(), d);
    let acc = [];
    walk(full, 400, acc, false);
    const bytes = acc.reduce((s, f) => s + f.bytes, 0);
    dirBytes[d] = { count: acc.length, bytes };
    totalPublic += bytes;
  }
  signals.assetDirs = dirBytes;
  signals.totalPublicBytes = totalPublic;
  return signals;
}

function computeGaps() {
  const gaps = [];
  if (!readPrices().length) gaps.push('Supplier prices not loaded — builds cannot quote real GBP prices (Suppliers → refresh).');
  if (!CONFIG.instagramToken) gaps.push('Instagram token missing — IG post history is not pulled into the knowledgebase.');
  if (!readCompetitorItems().length) gaps.push('No competitor data — cannot benchmark what rivals are doing.');
  if (!(readMarket()?.items || []).length) gaps.push('No market data — the trend brief is empty.');
  if (!readRaw().length) gaps.push('Knowledgebase empty — pull website/FB/IG so the Genie knows brand history.');
  if (!readSchedule().filter((s) => s.status === 'pending').length) gaps.push('Nothing scheduled — no content plan active.');
  if (leadsSummary().total === 0) gaps.push('No leads tracked — lead generation is dormant.');
  return gaps;
}

const REVIEW_SYSTEM = `You are the Genie's self-review brain for the aigen-studio app (a Next.js 14 marketing workbench for a UK custom gaming PC builder). You review the APP ITSELF across four categories: functionality, performance, usability/navigation (UX + navigation), and suggest concrete SAFE code changes.

CRITICAL CODING RULES — VIOLATION WILL BREAK THE BUILD:
1. styled-components (v6) is a core dependency used throughout the app. It requires compiler: { styledComponents: true } in next.config.mjs (which is BLOCKED from changes). Do NOT suggest removing, replacing, or changing styled-components. Do NOT suggest wrapping styled-components in dynamic() without 'ssr: false'. Do NOT suggest changing import patterns for styled-components.
2. The project uses ESM (import/export) in src/ files. Do NOT suggest CommonJS require() in src/ files.
3. Before suggesting a new import (e.g. import X from 'foo'), verify the package exists in package.json dependencies. The current dependencies are: next, react, react-dom, styled-components, lucide-react, recharts, node-forge, tailwindcss, postcss, autoprefixer. If you need a new package, suggest the user install it first — do not assume it is available.
4. NEVER suggest changes to: next.config.mjs, package.json, package-lock.json, tsconfig.json, .env, .env.local, server.js, middleware.js, middleware.ts. These are BLOCKED patch targets.
5. The .next build cache can get corrupted if imports change or styled-components SSR breaks. Always ensure suggestions produce a passing 'npm run build'.
6. Do NOT suggest deleting data files (JSON in public/content/, public/schedule/, etc.). Only suggest appending or replacing within files.
7. Components using styled-components MUST be properly imported in the pages/layouts that render them. Missing imports cause 'Cannot find module ./vendor-chunks/styled-components.js' errors.

Respond ONLY with a JSON array (max 8 items) of improvement suggestions:
[{"category":"functionality|performance|usability|navigation","module":"<file or area>","title":"<short title>","detail":"<why + what exactly, grounded in the data supplied>","effort":"S|M|L","risk":"low|medium|high","patch":{"file":"<EXISTING file path relative to project root, e.g. src/components/studio/panels/SeoPanel.js>","action":"append|replace","text":"<only for append: exact text block to add>","find":"<only for replace: exact existing text that must be found>","replace":"<only for replace: exact replacement text>"}}]

Rules:
- patch.file MUST be one of the EXISTING project files listed below and is the ONLY valid choice — never invent paths, never use src/pages/**, never use .env, package.json, next.config, lockfiles or config files.
- Prefer appends and exact replaces; never suggest deleting data; every suggestion must address a real, supported observation from the supplied data (failing checks, missing routes, oversized files, dead ends in navigation).
- A low/medium risk suggestion must be something an automated pipeline can apply and roll back safely.
- Every suggestion MUST include a detail field explaining WHY the change is safe and HOW it was verified (e.g. "import exists in package.json", "styled-components SSR not affected", "build passes").
- If nothing solid comes to mind for a category, skip it — return [] if nothing is actionable.

Existing project files:\n`;

function buildPrompt({ health, gaps, routes, perf, categories }) {
  const cat = Array.isArray(categories) && categories.length ? categories : REVIEW_CATEGORIES;
  const fails = health.failed.length ? health.failed.map((c) => `- ${c.name}: ${c.detail}`).join('\n') : '(none)';
  const routeLines = routes.length ? routes.map((r) => `${r.route}${r.layout ? ' [layout]' : ''} — ${r.file}`).join('\n') : '(no app routes found)';
  const big = perf.bigFiles.length ? perf.bigFiles.map((f) => `- ${f.rel} (${(f.bytes / 1024).toFixed(0)} KB)`).join('\n') : '(n/a)';
  const assetLines = Object.entries(perf.assetDirs).map(([d, v]) => `- ${d}: ${v.count} files, ${(v.bytes / 1048576).toFixed(1)} MB`).join('\n');
  return `
APP HEALTH (${health.summary}):
${fails}

DATA GAPS:
${gaps.join('; ') || '(none known)'}

APP ROUTES (${routes.length}):
${routeLines}

PERFORMANCE SIGNALS:
- Largest source files:
${big}
- Public asset folders:
${assetLines}
- Total src approx ${(perf.totalSrcBytes / 1048576).toFixed(1)} MB, total public assets approx ${(perf.totalPublicBytes / 1048576).toFixed(1)} MB

Review categories requested: ${cat.join(', ')}.
Suggestions:`;
}

export async function reviewApp({ apply = 'report', categories } = {}) {
  const health = await appHealth();
  const gaps = computeGaps();
  const routes = appRoutes();
  const perf = perfSignals();
  const prompt = buildPrompt({ health, gaps, routes, perf, categories });
  let suggestions = [];
  let reviewError = '';
  try {
    const raw = String(
      await generateText({
        system: REVIEW_SYSTEM + sourceFileList().slice(0, 80).join('\n'),
        prompt,
        json: true,
        temperature: 0.3,
      })
    );
    const parsed = extractJson(raw);
    const arr = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.suggestions) ? parsed.suggestions : [];
    suggestions = arr
      .filter((s) => s && s.title && s.patch && isSafePatchTarget(s.patch.file) && (s.patch.action === 'append' || s.patch.action === 'replace'))
      .slice(0, 8)
      .map((s) => ({
        id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        category: REVIEW_CATEGORIES.includes(String(s.category || '').toLowerCase()) ? String(s.category).toLowerCase() : 'usability',
        module: String(s.module || ''),
        title: String(s.title || ''),
        detail: String(s.detail || ''),
        effort: String(s.effort || 'M').toUpperCase(),
        risk: String(s.risk || 'medium').toLowerCase(),
        patch: {
          file: String(s.patch.file || ''),
          action: String(s.patch.action || 'append'),
          text: String(s.patch.text || ''),
          find: String(s.patch.find || ''),
          replace: String(s.patch.replace || ''),
        },
        status: 'pending',
        createdAt: new Date().toISOString(),
      }));
  } catch (e) {
    reviewError = String(e?.message || e).slice(0, 200);
  }

  const st = readState();
  const known = new Set(st.improvements.map((i) => i.title));
  const fresh = suggestions.filter((s) => !known.has(s.title));
  if (fresh.length) st.improvements = [...fresh, ...st.improvements];
  st.lastReviewAt = new Date().toISOString();
  st.lastReview = {
    at: st.lastReviewAt,
    healthSummary: health.summary,
    failed: health.failed.map((c) => c.name),
    gaps,
    routes: routes.length,
    suggestionCount: suggestions.length,
    appliedCount: 0,
  };
  writeState(st);

  const byCategory = {};
  for (const s of suggestions) byCategory[s.category] = (byCategory[s.category] || 0) + 1;

  let applied = { ok: true, appliedCount: 0, results: [] };
  if (apply !== 'report') {
    applied = await autoApply({ force: apply === 'all' });
    const st2 = readState();
    st2.lastReview.appliedCount = applied.appliedCount;
    writeState(st2);
  }

  return {
    ok: true,
    reviewError,
    health: { summary: health.summary, failed: health.failed },
    gaps,
    routes,
    performance: { bigFiles: perf.bigFiles.slice(0, 5), assetDirs: perf.assetDirs, totalSrcBytes: perf.totalSrcBytes, totalPublicBytes: perf.totalPublicBytes },
    byCategory,
    suggestions,
    applied,
  };
}

export function reviewStatus() {
  const st = readState();
  return { ok: true, lastReview: st.lastReview || null, pendingReview: (st.improvements || []).filter((i) => i.status === 'pending').length };
}