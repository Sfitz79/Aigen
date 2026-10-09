import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { CONFIG, dataDir } from './config.js';
import { generateText, extractJson } from './llm.js';
import { appHealth } from './genieTools.js';
import { readPrices } from './suppliers.js';
import { readCompetitorItems } from './competitor.js';
import { readMarket } from './market.js';
import { readSchedule } from './schedule.js';
import { readRaw } from './knowledge.js';
import { leadsSummary } from './leads.js';

// dataDir() resolves to <cwd>/.local locally (unchanged) and to a writable
  // temp dir on Vercel. process.cwd()/.local threw ENOENT there because
  // /var/task is read-only and has no .local directory, 500-ing /api/org.
  const DIR = () => path.join(dataDir(), 'pcpitstop');
const STATE_FILE = () => path.join(DIR(), 'state.json');
const REPORTS_FILE = () => path.join(DIR(), 'reports.json');
const BACKUP_DIR = () => path.join(DIR(), 'backups');

function ensureDir() {
  fs.mkdirSync(DIR(), { recursive: true });
  fs.mkdirSync(BACKUP_DIR(), { recursive: true });
}

function readJson(p, fallback) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function writeJson(p, data) {
  ensureDir();
  fs.writeFileSync(p, JSON.stringify(data, null, 2));
}

const BLOCKED_PATCH_BASENAMES = new Set([
  '.env', '.env.local', '.env.production', '.env.development',
  'package.json', 'package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'npm-shrinkwrap.json',
  'next.config.mjs', 'next.config.js', 'next.config.ts', 'tsconfig.json', 'middleware.js', 'middleware.ts',
]);

export function isSafePatchTarget(file) {
  const abs = path.join(process.cwd(), file);
  if (!abs.startsWith(process.cwd() + path.sep)) return false;
  if (!/^(src|scripts)\//.test(file) && !/^public\/content\//.test(file) && file !== 'README.md') return false;
  const base = path.basename(file);
  if (BLOCKED_PATCH_BASENAMES.has(base)) return false;
  if (base.startsWith('.env')) return false;
  if (file.includes('.local') || file.includes('.next') || file.includes('node_modules')) return false;
  try {
    return fs.existsSync(abs) && fs.statSync(abs).isFile();
  } catch {
    return false;
  }
}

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
      if (['node_modules', '.next', '.git', '.local', 'out', 'dist', '.vercel'].includes(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|mjs|ts|tsx|jsx|json|md|ps1|css)$/.test(e.name)) out.push(path.relative(process.cwd(), p));
    }
  };
  for (const root of roots) walk(root);
  return out;
}

export function readState() {
  const st = readJson(STATE_FILE(), null);
  if (!st) {
    return {
      lastRunAt: null,
      autoApply: String(CONFIG.pcpitstopAutoApply || 'low'),
      improvements: [],
      applied: [],
      pendingCount: 0,
    };
  }
  return st;
}

function saveState(st) {
  writeJson(STATE_FILE(), st);
}

export function writeState(st) {
  saveState(st);
}

export function readReports() {
  return readJson(REPORTS_FILE(), []);
}

function computeGaps() {
  const gaps = [];
  if (!readPrices().length) gaps.push('Supplier prices not loaded — builds cannot quote real GBP prices (Suppliers → refresh).');
  if (!CONFIG.instagramToken) gaps.push('Instagram token missing — IG post history is not pulled into the knowledgebase.');
  if (!readCompetitorItems().length) gaps.push('No competitor data — cannot benchmark what is working for rivals.');
  if (!(readMarket()?.items || []).length) gaps.push('No market data — the trend brief is empty.');
  if (!readRaw().length) gaps.push('Knowledgebase empty — pull website/FB/IG so the Genie knows brand history.');
  if (!readSchedule().filter((s) => s.status === 'pending').length) gaps.push('Nothing scheduled — no content plan active.');
  if (leadsSummary().total === 0) gaps.push('No leads tracked — lead generation is dormant.');
  if (!CONFIG.tiktokToken) gaps.push('TikTok not connected — previous TikTok posts are not in the knowledgebase.');
  if (!CONFIG.pcpitstopUrl && !CONFIG.pcpitstopDir) gaps.push('PCPitstop community feed not configured (pcpitstopUrl / pcpitstopDir).');
  return gaps;
}

export async function runProofing({ suggest = true } = {}) {
  const health = await appHealth();
  const gaps = computeGaps();
  const report = {
    runAt: new Date().toISOString(),
    healthSummary: health.summary,
    checks: health.checks,
    failed: health.failed,
    gaps,
    suggestions: [],
  };

  let suggestions = [];
  if (suggest) {
    try {
      const sys =
        `You are PCPitstop, an independent quality community that watches over a Next.js 14 marketing app (aigen-studio) for a UK custom PC builder. ` +
        `You proof information and propose concrete, SAFE improvements to make the app and its marketing output better. ` +
        `CRITICAL CODING RULES — VIOLATION WILL BREAK THE BUILD:\n` +
        `1. styled-components (v6) is a core dependency used throughout the app. It requires compiler: { styledComponents: true } in next.config.mjs (BLOCKED from changes). Do NOT suggest removing, replacing, or changing styled-components. Do NOT suggest wrapping styled-components in dynamic() without 'ssr: false'.\n` +
        `2. The project uses ESM (import/export) in src/ files. Do NOT suggest CommonJS require() in src/ files.\n` +
        `3. Before suggesting a new import, verify the package exists in package.json. Current deps: next, react, react-dom, styled-components, lucide-react, recharts, node-forge, tailwindcss, postcss, autoprefixer. If you need a new package, suggest the user install it first.\n` +
        `4. NEVER suggest changes to: next.config.mjs, package.json, package-lock.json, tsconfig.json, .env, .env.local, server.js, middleware.js, middleware.ts. These are BLOCKED.\n` +
        `5. The .next build cache gets corrupted if imports change or styled-components SSR breaks. Always ensure suggestions produce a passing 'npm run build'.\n` +
        `6. Do NOT suggest deleting data files (JSON in public/content/, public/schedule/, etc.). Only suggest appending or replacing.\n` +
        `7. Components using styled-components MUST be properly imported in the pages/layouts that render them. Missing imports cause 'Cannot find module ./vendor-chunks/styled-components.js' errors.\n` +
        `Respond ONLY with a JSON array (max 6 items) of improvement suggestions: ` +
        `[{"module":"<file or area>","title":"<short title>","detail":"<why + what exactly, including verification that the change is safe>","effort":"S|M|L","risk":"low|medium|high","patch":{"file":"<EXISTING file path relative to project root, e.g. src/lib/schedule.js>","action":"append|replace","text":"<only for append: exact text block to add>","find":"<only for replace: exact existing text that must be found>","replace":"<only for replace: exact replacement text>"}}]. ` +
        `Rules: patch.file MUST be one of the existing project files listed below and is the ONLY valid choice — never invent paths, never use src/pages/**, never use .env, package.json, next.config, lockfiles or config files. ` +
        `Prefer appends and exact replaces; never suggest deleting data; every suggestion must explain WHY it is safe and HOW it was verified. If nothing solid comes to mind, return [].\n` +
        `Existing project files:\n${sourceFileList().slice(0, 80).join('\n')}`;
      const prompt = `Current health: ${health.summary}. Failed checks: ${health.failed.map((c) => c.name + ' (' + c.detail + ')').join('; ') || 'none'}. Gaps: ${gaps.join('; ') || 'none'}. Knowledge entries: ${readRaw().length}. Suggestions:`;
      const raw = String(await generateText({ system: sys, prompt, json: true, temperature: 0.3 }));
      const parsed = extractJson(raw);
      if (Array.isArray(parsed)) suggestions = parsed;
      else if (parsed && Array.isArray(parsed.suggestions)) suggestions = parsed.suggestions;
    } catch (e) {
      report.suggestErrors = String(e.message || e).slice(0, 200);
    }
  }
  suggestions = suggestions
    .filter((s) => s && s.title && s.patch && isSafePatchTarget(s.patch.file) && (s.patch.action === 'append' || s.patch.action === 'replace'))
    .slice(0, 6)
    .map((s) => ({
      id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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
  report.suggestions = suggestions;

  const st = readState();
  const known = new Set(st.improvements.map((i) => i.title));
  const fresh = suggestions.filter((s) => !known.has(s.title));
  if (fresh.length) st.improvements = [...fresh, ...st.improvements];
  st.lastRunAt = report.runAt;
  saveState(st);

  const reports = readReports();
  reports.unshift({ runAt: report.runAt, healthSummary: report.healthSummary, failed: report.failed.map((c) => ({ name: c.name, detail: c.detail })), gaps, suggestionCount: suggestions.length });
  writeJson(REPORTS_FILE(), reports.slice(0, 20));

  return { ok: true, report, state: st };
}

export function listImprovements() {
  return readState().improvements || [];
}

function backup(file) {
  const bd = BACKUP_DIR();
  ensureDir();
  const name = path.basename(file);
  const dest = path.join(bd, `${Date.now()}-${name}`);
  fs.copyFileSync(file, dest);
  return dest;
}

function applyPatch(patch) {
  if (!isSafePatchTarget(patch.file)) {
    throw new Error(`Not a safe patch target (missing, outside project, or blocked config/secret file): ${patch.file}`);
  }
  const file = path.join(process.cwd(), patch.file);
  const backupPath = backup(file);
  const content = fs.readFileSync(file, 'utf8');
  if (patch.action === 'append') {
    fs.writeFileSync(file, content.endsWith('\n') ? content + patch.text + '\n' : content + '\n' + patch.text + '\n');
    return { backupPath, action: 'append' };
  }
  if (patch.action === 'replace') {
    if (!patch.find) throw new Error('Replace patch is missing find text.');
    const idx = content.indexOf(patch.find);
    if (idx === -1) {
      fs.copyFileSync(backupPath, file);
      throw new Error(`Find text not present in ${patch.file}. No change made.`);
    }
    const next = content.slice(0, idx) + patch.replace + content.slice(idx + patch.find.length);
    fs.writeFileSync(file, next);
    return { backupPath, action: 'replace' };
  }
  throw new Error(`Unknown patch action: ${patch.action}`);
}

function isSourceFile(file) {
  return /\.(js|jsx|ts|tsx|css|mjs)$/.test(file) && file.startsWith('src/');
}

function verifyBuild() {
  // A `next build` IN THE PRODUCTION CONTAINER TAKES THE STUDIO DOWN. Measured
  // 2026-10-09, and this guard exists because of it.
  //
  // The unattended window opened at 00:00 and, for the first time in ~9 days, the
  // workforce actually ran (the in-process heartbeat had been failing 401 and the busy
  // flag had been latched; both fixed earlier the same evening). autoApply() picked up
  // a pending low-risk source improvement and called verifyBuild(), which ran
  //
  //   next build      with cwd = process.cwd() = /app
  //
  // inside the LIVE container. A Next build deletes and rewrites /app/.next, so it
  // removed BUILD_ID, build-manifest.json, routes-manifest.json,
  // required-server-files.json and every other production manifest while the server was
  // running. The app died on "Could not find a production build in the '.next'
  // directory" and restarted 17 times.
  //
  // The container image was fine throughout - verified by running `ls /app/.next` from
  // the image, which still had BUILD_ID and server/ + static/. Only the RUNNING
  // container's writable layer had been clobbered, so a `--force-recreate` restored
  // service in about 40 seconds.
  //
  // It is not acceptable to leave a scheduled job able to delete the live build, so
  // this now REFUSES in production and says why, rather than building. A source patch
  // still has to be verified somewhere, but that belongs on a dev machine or a
  // disposable build container - never on the box serving the Boss's studio.
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    const reason =
      'REFUSED: this is a production runtime. `next build` rewrites /app/.next and would ' +
      'delete the live BUILD_ID and manifests, taking the studio down. Verify source patches ' +
      'on a dev machine or a disposable build container instead.';
    console.error(`[pcpitstop] ${reason}`);
    return { ok: false, error: reason, refused: true, fatal: true };
  }

  // Invoke the real next binary directly (process.execPath + absolute bin path).
  // Running 'npm run build' via execSync/execFile breaks on Windows because npm
  // is a .cmd shim and the child cmd.exe does not inherit the nodejs PATH entry.
  try {
    const nextBin = path.join(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
    execSync(`"${process.execPath}" "${nextBin}" build`, { cwd: process.cwd(), timeout: 240000, stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, error: '' };
  } catch (e) {
    const msg = String(e?.stdout || e?.stderr || e?.message || 'build failed').slice(-3000);
    return { ok: false, error: msg };
  }
}

export async function applyImprovement(id, { force = false } = {}) {
  const st = readState();
  const imp = (st.improvements || []).find((i) => i.id === id);
  if (!imp) return { ok: false, error: 'Improvement not found.' };
  if (imp.status === 'applied') return { ok: false, error: 'Already applied.' };
  if (!force && imp.risk === 'high') return { ok: false, error: 'High-risk improvement requires explicit approval.' };

  const healthBefore = await appHealth();
  const beforeCount = healthBefore.checks.length - healthBefore.failed.length;

  let result;
  try {
    result = applyPatch(imp.patch);
  } catch (e) {
    imp.status = 'failed';
    imp.error = String(e.message || e).slice(0, 200);
    imp.appliedAt = new Date().toISOString();
    saveState(st);
    return { ok: false, error: imp.error };
  }

  const isSource = isSourceFile(imp.patch.file);
  const buildCheck = isSource ? verifyBuild() : { ok: true, error: '' };
  if (isSource && !buildCheck.ok) {
    fs.copyFileSync(result.backupPath, path.join(process.cwd(), imp.patch.file));
    imp.status = 'failed';
    imp.error = `Build failed after apply — rolled back. ${String(buildCheck.error).slice(-300)}`;
    imp.appliedAt = new Date().toISOString();
    saveState(st);
    return { ok: false, error: imp.error, rolledBack: true };
  }

  const healthAfter = await appHealth();
  const afterCount = healthAfter.checks.length - healthAfter.failed.length;
  if (afterCount < beforeCount) {
    fs.copyFileSync(result.backupPath, path.join(process.cwd(), imp.patch.file));
    imp.status = 'failed';
    imp.error = `Health regressed (${beforeCount}/${healthBefore.checks.length} → ${afterCount}/${healthAfter.checks.length}) — rolled back.`;
    imp.appliedAt = new Date().toISOString();
    saveState(st);
    return { ok: false, error: imp.error, rolledBack: true };
  }

  imp.status = 'applied';
  imp.appliedAt = new Date().toISOString();
  imp.patch.backupPath = result.backupPath;
  imp.note = isSource ? 'Applied to source and verified with a production build.' : 'Applied to source — restart the app to activate.';
  saveState(st);

  st.applied = st.applied || [];
  st.applied.push({ id: imp.id, title: imp.title, file: imp.patch.file, at: imp.appliedAt, healthAfter: healthAfter.summary });
  saveState(st);

  return { ok: true, improvement: imp, healthAfter: healthAfter.summary };
}

export async function autoApply() {
  // Gated autonomous apply: applies pending low/medium-risk improvements with
  // full defensive verification in applyImprovement (backup + build check +
  // health-regression rollback). Risk gate comes from CONFIG.pcpitstopAutoApply
  // ('off' | 'low' | 'medium'); 'medium' also allows medium-risk suggestions.

  // NEVER AUTO-APPLY SOURCE PATCHES ON A PRODUCTION RUNTIME. Measured 2026-10-09: at
  // 00:00, when the unattended window opened and the workforce first actually ran,
  // this reached verifyBuild() and executed `next build` inside the live container.
  // That deleted /app/.next's BUILD_ID and manifests and the studio restart-looped 17
  // times on "Could not find a production build".
  //
  // Each patch would have rolled its own source file back, which makes this look
  // self-healing - but the BUILD was already destroyed, and nothing rolls that back.
  // Refusing here, before any file is touched, is the only version of this that is
  // actually safe.
  if (String(process.env.NODE_ENV || '').toLowerCase() === 'production') {
    const note =
      'Auto-apply skipped: this is a production runtime. Patching source here would run ' +
      '`next build` inside the live container and delete /app/.next. Run it on a dev ' +
      'machine or a disposable build container, then deploy the image.';
    console.warn(`[pcpitstop] ${note}`);
    return { ok: true, appliedCount: 0, results: [], skipped: 'production-runtime', note };
  }

  const st = readState();
  const improvements = (st.improvements || []).filter((i) => i.status === 'pending');
  const level = String(CONFIG.pcpitstopAutoApply || 'low').toLowerCase();
  if (level === 'off') return { ok: true, appliedCount: 0, results: [], note: 'Auto-apply is off (PCPITSTOP_AUTO_APPLY=off).' };
  const allowed = level === 'medium' ? new Set(['low', 'medium']) : new Set(['low']);
  const queue = improvements.filter((i) => allowed.has(String(i.risk || 'medium').toLowerCase())).slice(0, 4);
  if (!queue.length) return { ok: true, appliedCount: 0, results: [], note: `${improvements.length} pending improvement(s); none in the auto-apply risk band (${[...allowed].join('/')}).` };
  const results = [];
  for (const imp of queue) {
    try {
      const r = await applyImprovement(imp.id);
      results.push({ id: imp.id, title: imp.title, ok: r.ok, error: r.error || null, rolledBack: r.rolledBack || false, healthAfter: r.healthAfter || null });
    } catch (e) {
      results.push({ id: imp.id, title: imp.title, ok: false, error: String(e?.message || e).slice(0, 200) });
    }
  }
  const appliedCount = results.filter((r) => r.ok).length;
  return { ok: appliedCount > 0, appliedCount, results, note: `Auto-apply (risk band ${[...allowed].join('/')}): ${appliedCount}/${results.length} applied with verified build + health.` };
}

export async function ensureProofing() {
  const st = readState();
  const intervalMin = Number(CONFIG.pcpitstopIntervalMinutes || 60);
  const due = !st.lastRunAt || Date.now() - new Date(st.lastRunAt).getTime() > intervalMin * 60 * 1000;
  if (!due) return { ok: true, skipped: 'not due' };
  await runProofing({ suggest: false });
  return autoApply();
}

let loopStarted = false;

export function startBackgroundLoop() {
  if (loopStarted) return;
  loopStarted = true;
  const intervalMin = Math.max(5, Number(CONFIG.pcpitstopIntervalMinutes || 60));
  const run = () => {
    ensureProofing()
      .then((r) => console.log('[pcpitstop] background run:', JSON.stringify({ skipped: r.skipped || 'ran', applied: r.appliedCount })))
      .catch((e) => console.error('[pcpitstop] background run failed:', e?.message));
  };
  const t = setTimeout(run, 45 * 1000);
  t.unref?.();
  const iv = setInterval(run, intervalMin * 60 * 1000);
  iv.unref?.();
}
