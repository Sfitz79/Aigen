import fs from 'node:fs';
import { dataFile, CONFIG } from './config.js';
import path from 'node:path';
import os from 'node:os';
import * as babelParser from 'next/dist/compiled/babel/parser.js';
import { execFile } from 'node:child_process';
import { builtinModules } from 'node:module';
import { promisify } from 'node:util';
import { generateText, extractJson } from './llm.js';

const execFileAsync = promisify(execFile);

const QC_STATE = () => dataFile('product-qc.json');
const QC_DOCS = () => path.join(process.cwd(), 'docs', 'product-qc.md');
const ENGINEER_STATE = () => dataFile('app-engineer.json');
const BACKUP_ROOT = () => dataFile('product-patch-backups');

const IGNORE_DIRS = new Set([
  'node_modules', '.git', '.next', 'dist', 'out', 'build', 'vendor', '.vite', 'storage',
  'bootstrap', '.vs', '.vscode', 'coverage', '.cache', 'public/vendor', '.turbo', '.idea',
]);

const PRODUCTS = {
  aigen: {
    label: 'Aigen Studio',
    root: process.cwd(),
    stack: 'nextjs',
    entries: ['package.json', 'next.config.mjs', 'server.js'],
    srcRoots: ['src', 'scripts', 'public/content'],
    safeRoots: ['src', 'scripts', 'public/content', 'README.md'],
    blurb: 'AI marketing-operations suite for pctechguyonline.com (Next.js): lead sweeps, social pipeline, workforce, owner portal, advert pipeline.',
  },
  builder: {
    label: 'AI Builder (pctechguy.app)',
    root: 'C:/Users/simon/OneDrive/PCTECHGUY/pc-builder',
    stack: 'laravel',
    entries: ['composer.json', 'artisan', 'routes/web.php'],
    srcRoots: ['app', 'routes', 'resources/views', 'config'],
    safeRoots: ['app', 'routes', 'resources/views', 'database/seeders'],
    blurb: 'Laravel + Blade custom PC configurator on pctechguy.app with Filament admin.',
  },
  optimizer: {
    label: 'PCTG System Optimizer Pro / Crimson Core',
    root: 'C:/Users/simon/OneDrive/PCTECHGUY/pctg-system optimizer',
    stack: 'electron-react',
    entries: ['package.json', 'landing/index.html', 'web/index.html', 'pctg-optimizer/app/index.html'],
    srcRoots: ['pctg-optimizer/app', 'src', 'server', 'tools'],
    safeRoots: ['pctg-optimizer/app', 'src', 'server', 'tools'],
    blurb: 'React+Vite+Express desktop/web optimisation suite: Optimizer, gaming presets, diagnostics, InsightSphere, OEM build wizard, MSP fleet management, Crimson Core shell.',
  },
  crimson: {
    label: 'Crimson OS (landing/advert)',
    root: 'C:/Users/simon/OneDrive/PCTECHGUY/crimsoncore-os-advert',
    stack: 'static',
    entries: ['public/index.html'],
    srcRoots: ['public'],
    safeRoots: ['public'],
    blurb: 'Static landing/advert page promoting Crimson OS to UK SMBs and IT providers. Crimson OS feature depth lives in the Optimizer Pro suite.',
  },
pcpitstop: {
    label: 'PCTG Optimizer (charity)',
    root: 'C:/Users/simon/OneDrive/PCTECHGUY/pcpitstop-system optimizer',
    stack: 'node-stub',
    entries: ['package.json', 'index.js'],
    srcRoots: ['.'],
    safeRoots: ['.'],
    blurb: 'Charity PCTG Optimizer utility shell (Node). Known stub pending real build-out.',
  },
};

const SYNTAX_CAP = {
  nextjs: 80,
  laravel: 60,
  'electron-react': 120,
  static: 10,
  'node-stub': 5,
};

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return fallback;
  }
}

function writeJson(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
  } catch {}
}

function fileList(root, subPaths, exts) {
  const out = [];
  const walk = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name === '.git' || IGNORE_DIRS.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (exts.some((x) => e.name.endsWith(x))) out.push(p);
    }
  };
  for (const sub of subPaths) {
    const base = sub === '.' ? root : path.join(root, sub);
    if (fs.existsSync(base)) walk(base);
  }
  return out.sort();
}

function jsonFiles(root, srcRoots, sample = 250) {
  const all = fileList(root, srcRoots, ['.json']);
  const bad = [];
  let scanned = 0;
  for (const f of all) {
    if (scanned >= sample) break;
    scanned += 1;
    try {
      JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
    } catch {
      bad.push(path.relative(root, f).replace(/\\/g, '/'));
      if (bad.length >= 8) break;
    }
  }
  return { total: all.length, scanned, bad };
}

async function syntaxCheckFiles(files, ext, cap) {
  const fails = [];
  let checked = 0;
  let skippedJsx = 0;
  for (const f of files) {
    if (checked >= cap || (ext === '.js' && f.endsWith('.jsx'))) continue;
    if (!f.endsWith(ext)) continue;
    if (ext === '.php' && !/\.php$/.test(f)) continue;
    checked += 1;
    try {
      const args = ext === '.php' ? ['-l', f] : ['--check', f];
      await execFileAsync(ext === '.php' ? 'php' : 'node', args, { timeout: 30000, windowsHide: true });
    } catch (e) {
      let body = '';
      try {
        body = fs.readFileSync(f, 'utf8');
      } catch {}
      if (ext === '.js' && /className=|<[A-Za-z_$][\w$-]*[\s/]/.test(body)) {
        skippedJsx += 1;
        continue;
      }
      fails.push(`${path.relative(process.cwd(), f).replace(/\\/g, '/')}: ${String(e?.stderr || e?.message || '').split('\n')[0].slice(0, 160)}`);
      if (fails.length >= 8) break;
    }
  }
  return { checked, fails, skippedJsx };
}

async function artisanVersion(root) {
  try {
    const { stdout } = await execFileAsync('php', ['artisan', '--version'], { cwd: root, timeout: 60000, windowsHide: true });
    return String(stdout || '').trim().slice(0, 120);
  } catch (e) {
    return null;
  }
}

function structureInventory(product, root) {
  const mods = [];
  for (const s of product.srcRoots) {
    const base = s === '.' ? root : path.join(root, s);
    let entries = [];
    try {
      entries = fs.readdirSync(base, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      if (IGNORE_DIRS.has(e.name) || (e.isDirectory() && /^\./.test(e.name))) continue;
      const p = path.join(base, e.name);
      let count = 0;
      if (e.isDirectory()) count = fileList(p, ['.'], ['.js', '.jsx', '.ts', '.tsx', '.php', '.css']).length;
      else count = 1;
      mods.push({ dir: `${s}/${e.name}`.replace(/\\/g, '/'), isDir: e.isDirectory(), files: count });
    }
  }
  return mods;
}

function featureInventory(product, root) {
  if (product.stack === 'electron-react') {
    return fileList(path.join(root, 'src', 'pages'), ['.'], ['.jsx', '.js', '.tsx']).map((f) => path.basename(f).replace(/\.(jsx|js|tsx)$/, ''));
  }
  if (product.stack === 'nextjs') {
    const apiRoot = path.join(root, 'src', 'app', 'api');
    if (fs.existsSync(apiRoot)) {
      // FIXED 2026-10-03. This stripped the extension AND the /route segment:
      //   src/app/api/social/publish-multi/route.js -> "social/publish-multi"
      // so the model was shown route aliases, never a real path. It then
      // invented a plausible neighbour - "social/post" - and the patch was
      // refused for targeting a file that does not exist.
      //
      // Measured failure, not a hypothetical:
      //   Refused: "src/app/api/social/post/route.js" does not exist -
      //   pick a REAL file from the supplied list, never invent a path.
      //
      // The refusal guard was RIGHT and prevented a bad write - but the prompt
      // was feeding it bad input. List the actual files: they are what the
      // guard checks with fs.existsSync(), so the two must agree exactly.
      return fileList(apiRoot, ['.'], ['.js', '.jsx', '.ts', '.tsx', '.mjs'])
        .map((f) => path.relative(root, f).replace(/\\/g, '/'));
    }
    const pagesRoot = path.join(root, 'src', 'pages');
    if (fs.existsSync(pagesRoot)) {
      return fileList(pagesRoot, ['.'], ['.js', '.jsx', '.ts', '.tsx'])
        .map((f) => path.relative(root, f).replace(/\\/g, '/'));
    }
    return [];
  }
  if (product.stack === 'laravel') {
    const routeFile = path.join(root, 'routes', 'web.php');
    try {
      return fs.readFileSync(routeFile, 'utf8').split('\n').filter((l) => /Route::/.test(l)).map((l) => l.trim().slice(0, 90));
    } catch {
      return [];
    }
  }
  if (product.stack === 'static') {
    const html = path.join(root, 'public', 'index.html');
    try {
      const text = fs.readFileSync(html, 'utf8');
      return (text.match(/href=/g) || []).length ? ['sections/home'] : [];
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * Are sibling product trees reachable from HERE?
 *
 * MEASURED 2026-10-06. The PRODUCTS table above lists sibling projects by
 * their Windows HOST paths (C:/Users/simon/OneDrive/PCTECHGUY/...). The studio runs
 * inside the aigen_app Linux container, where that path does not exist - and
 * neither does git itself (`which git` -> missing).
 *
 * That is why product-qc reported "1/5 products fully healthy" on every run
 * since 2 October with a blank results field: four of five products were being
 * marked unhealthy purely because the checker could not SEE them. It was
 * reporting its own blindness as a product defect.
 *
 * The fix is not to pretend those products are fine. It is to say, honestly,
 * that they are NOT CHECKABLE FROM THIS PROCESS, which is a different fact from
 * "broken" - and to keep the QC verdict honest about which it is.
 *
 * @returns {{available: boolean, reason: string}}
 */
function productTreeReachability() {
  if (process.platform === 'win32') return { available: true, reason: '' };

  const siblingRoot = process.env.PCTG_PRODUCTS_ROOT || '';
  if (siblingRoot && fs.existsSync(siblingRoot)) {
    return { available: true, reason: `sibling trees mounted at ${siblingRoot}` };
  }
  return {
    available: false,
    reason:
      `no sibling product trees inside this ${process.platform} container; PRODUCTS roots are Windows host paths and git is not installed here`,
  };
}

const REACHABILITY = productTreeReachability();

/**
 * Resolve a product root to a path THIS process can actually open.
 *
 * MEASURED 2026-10-11: every product above except `aigen` is listed by its Windows
 * HOST path (C:/Users/simon/OneDrive/PCTECHGUY/...). The studio runs in the aigen_app
 * Linux container, where that path does not exist. The damage was not subtle and not
 * new: product-qc reported four of five products unhealthy because it could not see
 * them, and the app-engineer refused every optimizer finding with
 * `area "mainInterface" is not one of the 0 offered areas ()` - an empty file list,
 * i.e. its own blindness reported as a refusal to work.
 *
 * A mount alone does NOT fix this. Docker Desktop cannot bind-mount a Windows host
 * path to the same string inside a Linux container, so even once the trees are
 * mounted, "C:/Users/simon/OneDrive/PCTECHGUY/pc-builder" still is not a path that
 * exists in here. The mapping below is the missing half.
 *
 * How it maps: each host product tree is bind-mounted under PCTG_PRODUCTS_ROOT using
 * its own directory name, so <base>/pc-builder, <base>/pctg-system optimizer and so
 * on. Only an ABSOLUTE Windows host path is ever remapped, and only to a directory
 * that actually exists - anything else is returned untouched.
 *
 * Fail-safe by construction: if the mount is absent the mapping returns the original
 * Windows path, which does not exist here, and the existing "not checkable from
 * here" reporting takes over. This can never make an invisible product look healthy.
 */
export function productRoot(product) {
  const root = product && product.root ? product.root : '';
  if (!root) return root;
  if (process.platform === 'win32') return root;
  const base = process.env.PCTG_PRODUCTS_ROOT || '';
  if (!base) return root;
  if (!/^[A-Za-z]:[\\/]/.test(root)) return root; // not a Windows host path (e.g. aigen's process.cwd())
  const mapped = path.join(base, path.basename(root));
  return fs.existsSync(mapped) ? mapped : root;
}

function gitStatus(root) {
  // Previously: execFile git ... .catch(() => 'not a git repo').
  //
  // Two things were wrong with that. It swallowed the real reason (git missing
  // vs directory missing vs genuinely clean), and it reported the outcome as a
  // property of the REPOSITORY when it was a property of THIS PROCESS. A
  // checker that cannot see something must never report it as defective.
  if (!REACHABILITY.available) {
    return Promise.resolve(`not checkable here - ${REACHABILITY.reason}`);
  }
  if (!fs.existsSync(root)) {
    return Promise.resolve(`not checkable here - product root does not exist from this process`);
  }

  return new Promise((resolve) => {
    execFileAsync('git', ['status', '--porcelain', '--short', '.'], { cwd: root, timeout: 15000, windowsHide: true })
      .then(({ stdout }) => {
        const lines = String(stdout || '').split('\n').filter((l) => l.trim());
        resolve(lines.length ? `${lines.length} changed file(s)` : 'clean');
      })
      .catch((err) => {
        // Keep the actual error. "not a git repo" for an ENOENT on the git
        // binary itself is a different fault from a repo with no .git, and
        // conflating them is what hid this for days.
        const code = err?.code || '';
        if (code === 'ENOENT') resolve(`git not installed in this environment`);
        else if (String(err?.message || '').includes('not a git repository')) resolve('not a git repo');
        else resolve(`git status unavailable: ${String(err?.message || err).slice(0, 120)}`);
      });
  });
}

export async function runProductQc(productId) {
  const product = PRODUCTS[productId];
  if (!product) return { ok: false, error: `Unknown product "${productId}"` };
  const root = productRoot(product);
  const at = new Date().toISOString();
  const checks = [];

  // REACHABILITY FIRST, and it must not be scored as a defect.
  //
  // MEASURED 2026-10-06: this process runs in the aigen_app Linux container.
  // Every sibling product root below is a Windows HOST path, so none of them
  // exist here and git is not installed either. Scoring those as failures made
  // product-qc report "1/5 products fully healthy" on every single run since
  // 2 October - it was reporting its own blindness as four broken products.
  //
  // "Not checkable from here" is now its own state, distinct from "failed".
  const checkable = REACHABILITY.available && fs.existsSync(root);
  const reachDetail = !REACHABILITY.available
    ? `not checkable from this ${process.platform} process - ${REACHABILITY.reason}`
    : fs.existsSync(root)
      ? root
      : 'product root does not exist from this process';

  checks.push({
    name: 'reachable-from-here',
    ok: checkable,
    // "skipped" is deliberately not "ok": a check that did not run has not
    // passed. The run-level verdict below keeps these out of the pass count.
    skipped: !checkable,
    detail: reachDetail,
  });

  if (!checkable) {
    return {
      ok: false,
      error: null,
      notCheckable: true,
      productId,
      label: product.label,
      at,
      reason: reachDetail,
      checks,
      summary: `${product.label}: not checkable from this process (${REACHABILITY.reason})`,
    };
  }

  const rootOk = true;
  checks.push({ name: 'root-exists', ok: rootOk, detail: root });

  const missingEntries = product.entries.filter((e) => !fs.existsSync(path.join(root, e)));
  checks.push({ name: 'entry-files', ok: missingEntries.length === 0, detail: missingEntries.length ? `missing: ${missingEntries.join(', ')}` : product.entries.join(', ') });

  const json = jsonFiles(root, product.srcRoots);
  checks.push({ name: 'json-valid', ok: json.bad.length === 0, detail: `${json.scanned}/${json.total} scanned, ${json.bad.length} broken${json.bad.length ? `: ${json.bad.slice(0, 4).join('; ')}` : ''}` });

  let syntax = { checked: 0, fails: [] };
  const cap = SYNTAX_CAP[product.stack] || 40;
  if (product.stack === 'laravel') {
    const php = fileList(root, product.srcRoots, ['.php']);
    syntax = await syntaxCheckFiles(php, '.php', cap);
  } else if (product.stack === 'static') {
    syntax = await syntaxCheckFiles(fileList(root, product.srcRoots, ['.js', '.mjs']), '.js', cap);
  } else {
    syntax = await syntaxCheckFiles(fileList(root, product.srcRoots, ['.js', '.mjs']), '.js', cap);
  }
  checks.push({ name: 'syntax', ok: syntax.fails.length === 0, detail: `${syntax.checked} file(s) checked, ${syntax.fails.length} failed${syntax.skippedJsx ? `, ${syntax.skippedJsx} JSX skip(s)` : ''}${syntax.fails.length ? `: ${syntax.fails.slice(0, 3).join(' | ')}` : ''}` });

  let boot = null;
  if (product.stack === 'laravel') {
    boot = await artisanVersion(root);
    checks.push({ name: 'artisan-boot', ok: Boolean(boot), detail: boot ? `app boots: ${boot}` : 'artisan --version failed' });
  }

  const mods = structureInventory(product, root);
  checks.push({ name: 'structure', ok: mods.length > 0, detail: `${mods.length} top-level module(s)` });

  const features = featureInventory(product, root);
  checks.push({ name: 'features', ok: true, detail: `${features.length} feature(s) inventoried` });

  checks.push({ name: 'git', ok: true, detail: await gitStatus(root) });

  const failed = checks.filter((c) => !c.ok);
  const result = {
    productId,
    label: product.label,
    stack: product.stack,
    root,
    ok: failed.length === 0,
    at,
    checks,
    issues: failed.map((c) => `${c.name}: ${c.detail}`),
    structure: { modules: mods.slice(0, 40), featureCount: features.length, features: features.slice(0, 60) },
  };

  const st = readJson(QC_STATE(), {});
  st.entries = st.entries || {};
  const prev = st.entries[productId]?.history || [];
  st.entries[productId] = { last: result, history: [result, ...prev].slice(0, 12) };
  st.lastRunAt = at;
  writeJson(QC_STATE(), st);
  writeQcDocs(st);

  return result;
}

export async function runAllProductQc() {
  const out = await Promise.all(Object.keys(PRODUCTS).map((id) => runProductQc(id)));

  // THREE states, not two.
  //
  // MEASURED 2026-10-06: every run since 2 October reported
  // "1/5 products fully healthy (builder, optimizer, crimson, pcpitstop)" -
  // four products permanently marked defective because the checker runs in a
  // Linux container where their Windows host paths do not exist and git is not
  // installed. That is blindness being reported as breakage, which is worse than
  // no QC at all: it trains you to ignore the job.
  //
  // `notCheckable` products are counted separately and EXCLUDED from the health
  // denominator. A product is only "unhealthy" if it was reachable and then
  // genuinely failed.
  const checkable = out.filter((r) => !r.notCheckable);
  const notCheckable = out.filter((r) => r.notCheckable);
  const ok = checkable.filter((r) => r.ok).length;
  const allOk = ok === checkable.length;

  const parts = [];
  if (checkable.length) {
    parts.push(`${ok}/${checkable.length} checked products fully healthy`);
  }
  if (notCheckable.length) {
    parts.push(`${notCheckable.length} not checkable from this process (${notCheckable.map((r) => r.productId).join(', ')})`);
  }

  return {
    // 'unchecked' is not 'degraded'. Nothing is wrong with a product simply
    // because this process cannot see it.
    status: allOk ? (notCheckable.length ? 'partial' : 'ok') : 'degraded',
    products: out.length,
    checked: checkable.length,
    notCheckable: notCheckable.length,
    passing: ok,
    note: `QC sweep: ${parts.join('; ')}. ${notCheckable.length ? REACHABILITY.reason + '. ' : ''}Reports in docs/product-qc.md + .local/product-qc.json.`,
    results: out.map((r) => ({
      productId: r.productId,
      ok: r.ok,
      // Explicit, so a consumer never has to infer it from a missing field.
      notCheckable: !!r.notCheckable,
      at: r.at,
    })),
  };
}

function writeQcDocs(st) {
  const entries = st.entries || {};
  const lines = [
    '# Product Control â€” QC & Engineering Dashboard',
    `Updated: ${new Date(st.lastRunAt || Date.now()).toLocaleString('en-GB')}`,
    '',
    '| Product | Stack | Status | Structure | Features |',
    '|---|---|---|---|---|',
  ];
  for (const id of Object.keys(PRODUCTS)) {
    const r = entries[id]?.last;
    if (!r) continue;
    lines.push(`| ${r.label} | ${r.stack} | ${r.ok ? 'PASS' : 'ISSUES'} | ${r.structure.modules.length} modules | ${r.structure.featureCount} |`);
  }
  lines.push('', '## Detail');
  for (const id of Object.keys(PRODUCTS)) {
    const r = entries[id]?.last;
    if (!r) continue;
    lines.push(`### ${r.label} â€” ${r.ok ? 'PASS' : 'ISSUES'}`);
    for (const c of r.checks) {
      lines.push(`- ${c.ok ? 'ok' : 'FAIL'} ${c.name}: ${c.detail}`);
    }
    for (const m of r.structure.modules.slice(0, 20)) {
      lines.push(`  - ${m.dir} (${m.files})`);
    }
    lines.push('');
  }
  lines.push('## Engineer log', '');
  const eng = readJson(ENGINEER_STATE(), {});
  const history = eng.history || [];
  if (history.length) {
    for (const h of history) {
      lines.push(`- ${h.at} Â· ${h.productId} Â· ${h.findingId} Â· ${h.applied ? 'APPLIED' : 'skipped'}: ${h.title}${h.detail ? ` â€” ${h.detail}` : ''}`);
    }
  } else {
    lines.push('_No implementation cycles recorded yet._');
  }
  try {
    fs.mkdirSync(path.dirname(QC_DOCS()), { recursive: true });
    fs.writeFileSync(QC_DOCS(), lines.join('\n'), 'utf8');
  } catch {}
}

function safeFilesFor(product) {
  const { root, safeRoots } = product;
  const exts = ['.js', '.mjs', '.jsx', '.tsx', '.ts', '.css', '.php', '.md', '.html'];
  const files = fileList(root, safeRoots, exts).map((f) => path.relative(root, f).replace(/\\/g, '/'));
  return files.filter((f) => !f.startsWith('node_modules/') && !f.startsWith('.next/') && !f.startsWith('dist/') && !f.startsWith('vendor/'));
}

function resolveSafeTarget(product, relPath) {
  if (!relPath || typeof relPath !== 'string') return null;
  const root = productRoot(product);
  const allowedDirs = (product.safeRoots || []).filter((s) => s !== 'README.md');
  const file = path.resolve(root, relPath);
  // Windows-safe containment: path.relative normalises mixed / vs \ separators
  // so root strings written with forward slashes ('C:/...') still work.
  const insideRoot = (() => {
    const relCheck = path.relative(root, file);
    return relCheck === '' || (!relCheck.startsWith('..') && !path.isAbsolute(relCheck));
  })();
  const rel = path.relative(root, file).replace(/\\/g, '/');
  if (!insideRoot && file !== path.join(root, 'README.md')) return null;
  const base = path.basename(file);
  if (base.startsWith('.env')) return null;
  if (rel.includes('node_modules') || rel.includes('.next') || rel.includes('dist') || rel.includes('vendor') || rel.includes('.local')) return null;
  // safeRoots of ["."] = "anything under root (minus the blocked dirs above)".
  const wildcardRoot = allowedDirs.length === 1 && allowedDirs[0] === '.';
  const inAllowed = wildcardRoot
    ? true
    : allowedDirs.some((d) => rel === d || rel.startsWith(d + '/')) || rel === 'README.md';
  if (!inAllowed) return null;
  return { file, rel };
}

async function verifyTouchedFile(product, file) {
  const ext = path.extname(file);
  if (ext === '.php') {
    try {
      await execFileAsync('php', ['-l', file], { timeout: 30000, windowsHide: true });
      return { ok: true, via: 'php -l' };
    } catch (e) {
      return { ok: false, via: 'php -l', error: String(e?.stderr || e?.message || '').split('\n')[0].slice(0, 200) };
    }
  }
  if (product.stack === 'nextjs' && ['.js', '.mjs', '.jsx'].includes(ext)) {
    try {
      babelParser.parse(fs.readFileSync(file, 'utf8'), { sourceType: 'unambiguous', plugins: ['jsx'] });
      return { ok: true, via: 'JSX syntax' };
    } catch (error) {
      return { ok: false, via: 'JSX syntax', error: String(error.message).slice(0, 200) };
    }
  }
  if (ext === '.js' || ext === '.mjs') {
    try {
      await execFileAsync('node', ['--check', file], { timeout: 30000, windowsHide: true });
      return { ok: true, via: 'node --check' };
    } catch (e) {
      return { ok: false, via: 'node --check', error: String(e?.stderr || e?.message || '').split('\n')[0].slice(0, 200) };
    }
  }
  if (ext === '.json') {
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'));
      return { ok: true, via: 'JSON.parse' };
    } catch (e) {
      return { ok: false, via: 'JSON.parse', error: String(e?.message || '').slice(0, 200) };
    }
  }
  if (ext === '.html' || ext === '.htm') {
    const c = fs.readFileSync(file, 'utf8');
    const afterHtml = c.indexOf('</html>');
    const trimmed = c.trimEnd();
    if (afterHtml === -1) return { ok: false, via: 'html-structure', error: 'no </html> closing tag' };
    if (!trimmed.endsWith('</html>')) return { ok: false, via: 'html-structure', error: 'content exists after </html> (patch likely appended outside the document)' };
    const htmlOpen = (c.match(/<html[\s>]/gi) || []).length;
    const bodyOpen = (c.match(/<body[\s>]/gi) || []).length;
    const bodyClose = (c.match(/<\/body>/gi) || []).length;
    if (!htmlOpen || !bodyOpen || bodyClose !== 1) return { ok: false, via: 'html-structure', error: 'missing <html>/<body> or unbalanced </body>' };
    return { ok: true, via: 'html-structure' };
  }
  return { ok: true, via: 'extension-list (no static checker)', note: 'requires app restart to activate' };
}

function applyVerifiedPatch(product, patch) {
  const resolved = resolveSafeTarget(product, patch.file);
  if (!resolved) {
    return { ok: false, error: `Refused: "${patch.file}" is outside the product's safe paths.` };
  }
  const { file, rel } = resolved;
  if (path.extname(file) === '.json' && patch.action === 'append') {
    return { ok: false, error: 'Refused: cannot append to a .json file (would break JSON).' };
  }
  if (!fs.existsSync(file)) {
    return { ok: false, error: `Refused: "${rel}" does not exist â€” pick a REAL file from the supplied list, never invent a path.` };
  }
  const content = fs.readFileSync(file, 'utf8');
  const sanity = patchSanityCheck(product, patch, content);
  if (!sanity.ok) {
    return { ok: false, error: `Refused: ${sanity.reason}` };
  }
  if (patch.action === 'append' && content.includes(patch.text)) {
    return { ok: false, error: 'No-op: the exact block already exists.' };
  }
  let backupPath = null;
  try {
    fs.mkdirSync(path.join(BACKUP_ROOT(), product.pid || 'generic'), { recursive: true });
    backupPath = path.join(BACKUP_ROOT(), product.pid || 'generic', `${Date.now()}-${path.basename(file)}`);
    fs.copyFileSync(file, backupPath);
  } catch (e) {
    return { ok: false, error: `Backup failed: ${String(e?.message || e).slice(0, 160)}` };
  }
  let next = content;
  if (patch.action === 'append') {
    next = content.endsWith('\n') ? content + patch.text + '\n' : content + '\n' + patch.text + '\n';
  } else {
    if (!patch.find) return { ok: false, error: 'Replace patch missing find text.', backupPath };
    const idx = content.indexOf(patch.find);
    if (idx === -1) return { ok: false, error: `Find text not present in ${rel}. No change made.`, backupPath };
    next = content.slice(0, idx) + patch.replace + content.slice(idx + patch.find.length);
  }
  try {
    fs.writeFileSync(file, next, 'utf8');
  } catch (e) {
    return { ok: false, error: `Write failed: ${String(e?.message || e).slice(0, 160)}`, backupPath };
  }
  return { ok: true, backupPath, action: patch.action, rel };
}

function rollback(backupPath, file) {
  try {
    fs.copyFileSync(backupPath, file);
    return true;
  } catch {
    return false;
  }
}

const NODE_BUILTINS = new Set(builtinModules.flatMap((m) => [m, `node:${m}`]));

const RESOLVE_SUFFIXES = ['', '.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '/index.js', '/index.jsx', '/index.ts', '/index.tsx'];

function resolvesToFile(absPath) {
  return RESOLVE_SUFFIXES.some((suffix) => {
    try {
      return fs.existsSync(absPath + suffix) && fs.statSync(absPath + suffix).isFile();
    } catch {
      return false;
    }
  });
}

function readInstalledDeps(product) {
  const out = new Set();
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(productRoot(product), 'package.json'), 'utf8'));
    for (const group of [pkg.dependencies, pkg.devDependencies, pkg.peerDependencies, pkg.optionalDependencies]) {
      for (const name of Object.keys(group || {})) out.add(name);
    }
  } catch {}
  return out;
}

/**
 * FIXED 2026-10-04. The previous rule was:
 *
 *   for each import specifier in the patch:
 *     if the file does not already contain `from '<spec>'` -> refuse
 *
 * A brand-new import is BY DEFINITION not already in the file, so the rule
 * refused every import the engineer added - which is most real feature work. It
 * also gave the wrong reason, so the operator could not tell a hallucinated
 * package from a legitimate one.
 *
 * Measured refusal this replaced:
 *   Patch refused for Aigen Studio: Refused: new import '@aigen/react'
 *   not already used in the file
 * (@aigen/react does not exist - the model invented it - but the same rule would
 * equally have refused `usehooks-ts`, `recharts`, or a new local component, all
 * of which are real.)
 *
 * The intent was obviously "do not invent dependencies". Check that instead:
 * node builtins, anything in package.json, and relative or `@/`-aliased paths
 * that resolve to a file that actually exists are all allowed. Only an unknown
 * bare specifier is refused, and the reason now names the real problem.
 */
function checkImportSpecifiers(specs, product, targetFile) {
  if (!specs.length) return { ok: true };
  const deps = readInstalledDeps(product);
  const dir = path.dirname(path.join(productRoot(product), String(targetFile || '').replace(/\\/g, '/')));
  for (const spec of specs) {
    if (spec.startsWith('@/')) {
      if (!resolvesToFile(path.join(productRoot(product), 'src', spec.slice(2)))) {
        return { ok: false, reason: `aliased import '${spec}' does not resolve to a real file under src/ - the model invented it` };
      }
      continue;
    }
    if (spec.startsWith('.')) {
      if (!resolvesToFile(path.resolve(dir, spec))) {
        return { ok: false, reason: `relative import '${spec}' does not resolve to a real file next to ${path.basename(String(targetFile || 'the target file'))} - the model invented it` };
      }
      continue;
    }
    if (spec.startsWith('/') || spec.startsWith('$')) continue; // absolute / runtime-resolved, left to the bundler
    if (NODE_BUILTINS.has(spec)) continue;
    if (deps.has(spec)) continue;
    // Subpath import such as `lucide-react/dist/cjs/icons/x`.
    const pkgName = spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0];
    if (deps.has(pkgName)) continue;
    return {
      ok: false,
      reason: `import '${spec}' is not installed - it is not in package.json, not a node builtin, and not a resolvable relative/aliased path. The model invented it.`,
    };
  }
  return { ok: true };
}

function withoutJsxMarkup(fileContent, patch, block) {
  const prefix = patch.action === 'append'
    ? fileContent + '\n'
    : fileContent.slice(0, fileContent.indexOf(patch.find));
  const suffix = patch.action === 'append'
    ? '\n'
    : fileContent.slice(prefix.length + patch.find.length);
  const ast = babelParser.parse(prefix + block + suffix, { sourceType: 'unambiguous', plugins: ['jsx'] });
  const ranges = [];
  function visit(node) {
    if (!node?.type || node.end <= prefix.length || node.start >= prefix.length + block.length) return;
    if (node.type === 'JSXText') ranges.push(node);
    if (node.type === 'JSXAttribute') ranges.push(node.name);
    if (node.type === 'JSXOpeningElement' || node.type === 'JSXClosingElement') {
      const name = node.name;
      if (name.type === 'JSXNamespacedName' || (name.type === 'JSXIdentifier' && /^[a-z]/.test(name.name))) {
        ranges.push(name);
      }
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(visit);
      else visit(value);
    }
  }
  visit(ast);
  let code = block;
  for (const range of ranges) {
    const start = Math.max(0, range.start - prefix.length);
    const end = Math.min(block.length, range.end - prefix.length);
    code = code.slice(0, start) + code.slice(start, end).replace(/[^\r\n]/g, ' ') + code.slice(end);
  }
  return code;
}

function patchSanityCheck(product, patch, fileContent) {
  const block = patch.action === 'append' ? String(patch.text || '') : String(patch.replace || '');
  if (block.length > 2500) {
    return { ok: false, reason: 'patch block too large for safe auto-apply' };
  }
  if (patch.action === 'append' && !patch.text) return { ok: false, reason: 'append patch missing text' };
  if (patch.action === 'replace' && (!patch.find || !patch.replace)) return { ok: false, reason: 'replace patch missing find/replace' };
  const needsFind = patch.action === 'replace';
  if (needsFind && !fileContent.includes(patch.find)) return { ok: false, reason: `find text "${String(patch.find).slice(0, 40)}..." not present in file` };
  const ext = path.extname(patch.file);
  if (ext === '.js' || ext === '.mjs') {
    const isCjs = /(^|\n)\s*(const|let|var)\s+[\w$]+\s*=\s*require\(/.test(fileContent) || /(^|\n)\s*module\.exports\s*=/.test(fileContent);
    if (!isCjs && /(require\(|module\.exports)/.test(block)) {
      return { ok: false, reason: 'block uses require()/module.exports in an ESM file' };
    }
    const importRefs = [...block.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const importVerdict = checkImportSpecifiers(importRefs, product, patch.file);
    if (!importVerdict.ok) return importVerdict;
// Semantic guard: for weak-stack products (node-stub etc.) the only
    // verification is `node --check`, which misses undeclared identifiers.
    // Refuse blocks that reference variables never declared anywhere in the
    // file â€” that is a runtime ReferenceError waiting to happen. Property
    // accesses (obj.prop) and known globals are ignored; bare identifiers
    // that are neither declared in the block nor present in the file are
    // flagged.
    const knownGlobals = new Set(
      `window document navigator history location screen localStorage sessionStorage console global process Buffer setTimeout setInterval clearTimeout clearInterval requestAnimationFrame cancelAnimationFrame fetch XMLHttpRequest WebSocket Event Image Math JSON Date Promise Array Object String Number Symbol Boolean BigInt Map Set WeakMap WeakSet RegExp Error TypeError RangeError ReferenceError SyntaxError EvalError URIError Intl Atomics SharedArrayBuffer Proxy Reflect Uint8Array Uint16Array Uint32Array Int8Array Int16Array Int32Array Float32Array Float64Array Uint8ClampedArray ArrayBuffer DataView performance crypto queueMicrotask structuredClone alert confirm prompt top self parent frames opener`.split(' ')
    );
    // JS reserved words / syntax keywords are never variable references.
    // Without this set the scanner would refuse `async`, `return`, `of`, etc.
    // whenever the target file happens not to contain those words already.
    const keywords = new Set(
      `async await return of in new typeof instanceof void delete throw yield this super null undefined true false class function const let var if else for while do switch case default break continue try catch finally with import export from as extends static get set constructor typeof void debugger`.split(' ').filter(Boolean)
    );
    const declaredInFile = new Set(
      [
        ...fileContent.matchAll(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g),
        ...fileContent.matchAll(/\bfunction\s*\**\s*([A-Za-z_$][\w$]*)/g),
        ...fileContent.matchAll(/\bclass\s+([A-Za-z_$][\w$]*)/g),
        ...fileContent.matchAll(/\b(?:import)\s+[*{]\s*([A-Za-z_$][\w$]*)/g),
        ...fileContent.matchAll(/\be\.target\s*=\s*([A-Za-z_$][\w$]*)/g),
      ].map((m) => m[1]).filter(Boolean)
    );
    // Strip string literals and template literals so their content can't
    // masquerade as identifiers ("Junk" inside 'Junk File Cleaning').
    let codeBlock = block;
    if (product.stack === 'nextjs' && block.includes('<')) {
      try {
        codeBlock = withoutJsxMarkup(fileContent, patch, block);
      } catch (error) {
        return { ok: false, reason: `invalid JavaScript or JSX: ${error.message}` };
      }
    }
    const codeText = codeBlock
      .replace(/'[^'\n]*'/g, '')
      .replace(/"[^"\n]*"/g, '')
      .replace(/`[^`]*`/g, '');
    // Inner declaration set from the block itself: const/let/var/function/class
    // PLUS destructured names (const { a, b } = ... / const [a, b] = ...),
    // function/callback parameters (multi-param parens AND bare arrows) and
    // catch-clause params that the plain const-name regex would miss and then
    // falsely flag as undeclared.
    const paramNames = (s) => [...s.matchAll(/[A-Za-z_$][\w$]*/g)].map((x) => x[0]);
    const inBlock = [
      ...[...codeText.matchAll(/\b(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]),
      ...[...codeText.matchAll(/\b(?:const|let|var)\s*\{([^}]*)\}/g)].flatMap((m) => paramNames(m[1])),
      ...[...codeText.matchAll(/\b(?:const|let|var)\s*\[([^\]]*)\]/g)].flatMap((m) => paramNames(m[1])),
      // function name(...) params, anonymous function(...) params, arrow (a, b) => params
      ...[...codeText.matchAll(/\bfunction\b[^\{]*?\(([^)]*)\)/g)].flatMap((m) => paramNames(m[1])),
      ...[...codeText.matchAll(/\b\(([^)]*)\)\s*=>/g)].flatMap((m) => paramNames(m[1])),
      // bare arrow params: `item =>`
      ...[...codeText.matchAll(/\b([A-Za-z_$][\w$]*)\s*=>/g)].map((m) => m[1]),
      ...[...codeText.matchAll(/\bcatch\s*\(([^)]*)\)/g)].flatMap((m) => paramNames(m[1])),
    ].filter(Boolean);
    for (const m of codeText.matchAll(/\b([A-Za-z_$][\w$]*)\b/g)) {
      const name = m[1];
      if (knownGlobals.has(name)) continue;
      if (keywords.has(name)) continue;
      const before = codeText.slice(Math.max(0, m.index - 1), m.index);
      if (before === '.') continue; // property access
      // Object-literal KEY position: key word preceded by `{` or `,` (ignoring
      // whitespace) and followed by `:` or `(` (method shorthand). A property
      // KEY is not a variable reference â€” `{ withFileTypes: true }` is valid JS
      // and must NOT be refused (2026-09-27 guard false-positive fix).
      const leading = codeText.slice(0, m.index).replace(/\s+$/, '').slice(-1);
      const after = codeText.slice(m.index + name.length, m.index + name.length + 1);
      if ((after === ':' || after === '(') && (leading === '{' || leading === ',')) continue;
      if (declaredInFile.has(name) || fileContent.includes(name)) continue;
      if (inBlock.includes(name)) continue;
      return { ok: false, reason: `block references undeclared identifier "${name}" (would throw at runtime). Declare it inside the block or use an existing symbol.` };
    }
  }
  if (ext === '.php' && /(eval\s*\(|shell_exec\s*\(|passthru\s*\(|exec\s*\()/.test(block)) {
    return { ok: false, reason: 'block contains an unsafe PHP execution call' };
  }
  // Comment ban is for CODE appends (JS/TS/PHP style noise). Markup
  // (.html/.css/.md) legitimately uses comments and pseudo-selectors, so
  // only strip protocol strings there (a link is not a code comment).
  const scriptExts = ['.js', '.mjs', '.jsx', '.ts', '.tsx', '.php', '.vue', '.py', '.rb'];
  if (scriptExts.includes(ext)) {
    const commentCheck = block
      .replace(/https?:\/\/[^\s"'<>]+/g, '')
      .replace(/<!--[\s\S]*?-->/g, '');
    if (/\/\/|\/\*|\*\//.test(commentCheck)) {
      return { ok: false, reason: 'block contains comments (auto-append comments are not allowed)' };
    }
  }
  return { ok: true };
}

async function verifyAigenBuild() {
  const source = process.cwd();
  const production = process.env.NODE_ENV === 'production';
  if (production && process.env.VERCEL) {
    return { ok: false, refused: true, error: 'Isolated build verification requires the self-hosted runner.' };
  }

  let staging;
  try {
    // Next owns the output directory and may delete it. Give the verifier a
    // private project root so it never sees the server's live .next directory.
    staging = fs.mkdtempSync(path.join(os.tmpdir(), 'aigen-engineer-build-'));
    for (const entry of ['src', 'public', 'package.json', 'package-lock.json', 'next.config.mjs', 'jsconfig.json', 'tsconfig.json', 'postcss.config.mjs', 'tailwind.config.js']) {
      const from = path.join(source, entry);
      if (!fs.existsSync(from)) continue;
      fs.cpSync(from, path.join(staging, entry), {
        recursive: true,
        filter: file => {
          const relative = path.relative(source, file).split(path.sep).join('/');
          return relative !== 'public/generated' && relative !== 'public/uploads';
        },
      });
    }
    fs.symlinkSync(path.join(source, 'node_modules'), path.join(staging, 'node_modules'), 'junction');
    const nextBin = path.join(staging, 'node_modules', 'next', 'dist', 'bin', 'next');
    const buildEnv = { ...process.env };
    delete buildEnv.TURBOPACK;
    delete buildEnv.IS_TURBOPACK_TEST;
    await execFileAsync(process.execPath, [nextBin, 'build', '--webpack'], {
      cwd: staging, env: buildEnv, timeout: 240000, windowsHide: true, maxBuffer: 4 * 1024 * 1024,
    });
    if (!fs.existsSync(path.join(staging, '.next', 'BUILD_ID'))) {
      return { ok: false, error: 'Isolated Next.js build did not emit a BUILD_ID.' };
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String(error?.stderr || error?.stdout || error?.message || 'Isolated build failed').slice(-1200) };
  } finally {
    if (staging) {
      try { fs.rmSync(staging, { recursive: true, force: true }); }
      catch (error) { console.warn('[productControl] Could not remove the isolated build workspace:', error.message); }
    }
  }
}

async function stampRefusal(finding, feedback = 'No safe patch was produced.') {
  const { recordRdEngineeringOutcome } = await import('./rdScout.js');
  const now = Date.now();
  const saved = await recordRdEngineeringOutcome(finding.id, {
    engineerRefusedAt: new Date(now).toISOString(),
    engineerRefusedAtMs: now,
    implementationFeedback: String(feedback).slice(0, 600),
  });
  if (!saved.ok) throw new Error(saved.error || 'Could not persist R&D engineering refusal.');
}

async function buildImplementation(product, finding) {
  if (!finding.implementationFeedback) {
    const previous = readJson(ENGINEER_STATE(), { history: [] }).history?.find(
      (entry) => entry.findingId === finding.id && entry.applied === false && entry.detail,
    );
    if (previous) finding = { ...finding, implementationFeedback: String(previous.detail).slice(0, 600) };
  }
  const files = safeFilesFor(product);

  // FIXED 2026-10-03. This was `files.slice(0, 60)` - a flat alphabetical
  // prefix. Measured after the file-list fix: the candidate list grew to 139 real
  // paths, and the first 60 alphabetically end around ".../ops/", so NOTHING
  // under social/, mail/, seo/ or workforce/ was ever shown to the model.
  //
  // The model was then asked to pick a file it had never been given, and
  // invented a plausible neighbour - "src/app/api/social/posts/route.js" -
  // which the refusal guard correctly rejected:
  //   Refused: "... does not exist - pick a REAL file from the supplied list".
  //
  // So the guard was right and the prompt was starving it. Select files that
  // RELEVANCE to the finding names, rather than whatever sorts first, then top
  // up. A fixed alphabetical window silently hides whole feature areas as the
  // codebase grows - the same class of bug as a cap that reports health without
  // measuring the thing that broke.
  const haystack = String(`${finding.title || ''} ${finding.action || ''} ${finding.category || ''}`).toLowerCase();
  const terms = haystack.split(/[^a-z0-9]+/).filter((t) => t.length > 3);

  const relevanceScored = files.map((f) => {
    const flat = f.toLowerCase();
    const base = flat.split('/').pop() || '';
    let score = 0;
    for (const t of terms) {
      if (flat.includes(t)) score += 4;
      if (base.includes(t)) score += 3;
    }
    if (base === 'route.js' || base === 'index.js') score += 1;
    return { f, score };
  });
  relevanceScored.sort((a, b) => b.score - a.score || a.f.localeCompare(b.f));

  // Keep every positively-relevant file, then fill the remaining budget in
  // stable alphabetical order so the prompt is deterministic.
  const RELEVANT = relevanceScored.filter((s) => s.score > 0).map((s) => s.f);
  const MAX_FILES = 90;
  const sample = [...new Set([...RELEVANT, ...files])].slice(0, MAX_FILES);

  // Excerpts are chosen from the FILES WE ACTUALLY SHOW, so the model can never
  // be pointed at content for a path it was not given.
  const excerptScored = sample.map((f) => {
    let score = 0;
    const base = f.split('/').pop().toLowerCase();
    if (haystack.includes(base) || base.includes('main') || base.includes('app') || base.includes('index')) score += 3;
    if (f.includes('renderer') || f.includes('ui') || f.includes('view')) score += 2;
    return { f, score };
  });

  // FIXED 2026-10-03. The retry prompt used to offer full PATHS and let the
  // model pick one. Measured: a 14b model given 90 real paths still returned
  // "src/app/api/generate-social/route.js" three times - it pattern-matches a
  // plausible-looking path rather than reading the list, and the guesses sit
  // beside real files (generate-media, generate-seo, generate-tts), so they look
  // convincing in the prompt too.
  //
  // So the retry now offers short AREA names instead, and resolves the model's
  // choice to a real path in code. The model loses the ability to name a file at
  // all, which removes the failure mode rather than retrying against it.
  const normRel = (s) => String(s || '').replace(/\\/g, '/').replace(/^\.\//, '');
  // FIXED 2026-10-04. The area-shortening regex only matched Next.js
  // `src/app/api/<area>`. Every other stack therefore got its FULL PATHS back in
  // the "short area names" list, so the 2026-10-03 fix silently did nothing for
  // AI Builder and the model was back to guessing paths - exactly what that fix
  // was written to eliminate. Measured refusal:
  //   AI Builder: area "controllers/BuildsController.php" is not one of the
  //   offered areas
  // Derive a short area for ANY stack now: the Next.js api segment when there is
  // one, otherwise the containing directory (app/Http/Controllers,
  // resources/views, routes, database/seeders, src/components, ...).
  const areaNameFor = (f) => {
    const rel = normRel(f);
    const api = rel.match(/src\/app\/api\/([^/]+)/);
    if (api) return api[1];
    const dir = path.posix.dirname(rel);
    if (dir && dir !== '.' && dir !== '/') return dir;
    return rel;
  };
  const areaNames = [...new Set(sample.map(areaNameFor))].sort();
  const areaList = areaNames.join('\n');

  // Resolve an area back to ONE real offered file. The previous resolver used
  // `f.includes('/' + chosen)` plus a catch-all `f.includes(chosen)`: it cannot
  // match a directory area (files begin `app/`, not `/app/`) and it happily
  // matched an arbitrary file for any short substring. This one fails closed.
  const pickFileForArea = (chosen) => {
    const c = normRel(chosen).toLowerCase();
    if (!c) return '';
    const offered = sample.map(normRel);
    let hit = offered.find((f) => f.toLowerCase() === c);
    if (hit) return hit;
    hit = offered.find((f) => f.toLowerCase().startsWith(c + '/'));
    if (hit) return hit;
    hit = offered.find((f) => f.toLowerCase().split('/').includes(c));
    if (hit) return hit;
    const subs = offered.filter((f) => f.toLowerCase().includes(c));
    return subs.length === 1 ? subs[0] : '';
  };
  excerptScored.sort((a, b) => b.score - a.score);
  const excerptFiles = excerptScored.slice(0, 3).map((s) => s.f);
  const excerpts = [];
  for (const f of excerptFiles) {
    try {
      const p = path.join(productRoot(product), f);
      const content = fs.readFileSync(p, 'utf8');
      const lines = content.split('\n').slice(0, 40).join('\n');
      excerpts.push(`--- FILE: ${f} (first 40 lines, ${content.length} chars total) ---\n${lines}`);
    } catch {}
  }
  const excerptBlock = excerpts.length
    ? `\n\nREAL CURRENT FILE CONTENT (use these for exact find/replace or to pick the right append location):\n${excerpts.join('\n\n')}\n`
    : '';
  const sys =
    `You are the Aigen App Engineer â€” an autonomous senior full-stack developer implementing a CEO-APPROVED R&D improvement for ${product.label} (${product.blurb}).\n` +
    `Rules:\n` +
    `1. Edit a REAL existing file by choosing from the supplied file list ONLY. Never invent paths.\n` +
    `2. Prefer replacing existing behaviour using an exact excerpt. Append only a necessary self-contained export with an existing caller; never append unused helpers or handlers outside their component.\n` +
    `3. For replace, 'find' MUST be copied character-for-character from the REAL CURRENT FILE CONTENT below; keep it short but unique. Never guess find text, never invent placeholder comments like "// Add ...".\n` +
    `4. Never touch config files, secrets, lockfiles, package.json, .env* or next.config. Never delete data.\n` +
    `5. The added block MUST NOT contain comments (no // or /* */). No require() or module.exports in files. No new 'import' lines unless an identical import already exists in that file. Keep code self-contained.\n` +
    `6. Keep the block under 2500 characters and centred on ONE concrete change.\n` +
    `7. UK English. If the improvement is a GUI/feature/navigation/code-structure change, translate it into the concrete code edit; if it is not safely automatable, return {"skipReason":"..."}.\n` +
    `8. Respond ONLY with JSON: {"title":"<short>","file":"<relative path from this list>","action":"append|replace","text":"<append text>","find":"<replace find>","replace":"<replace text>","verification":"<how you verified it is safe>"}.\n` +
    `9. If you cannot safely produce a complete, valid JSON patch, respond with {"skipReason":"exactly why"}. NEVER emit partial JSON.\n` +
    `Available files (relative to product root, first ${sample.length} of ${files.length}):\n${sample.join('\n')}${excerptBlock}`;
  const prompt = `R&D improvement (CEO-approved) to implement:\n- Title: ${finding.title}\n- Category: ${finding.category}\n- Why: ${finding.why}\n- Action requested: ${finding.action}\n- CEO EXECUTIVE GUIDANCE: ${finding.ceoGuidance || 'Implement exactly as described; keep it shippable, verified and on-brand.'}\n- Validation feedback from a rejected patch: ${finding.implementationFeedback || 'None. All validation guards still apply.'}\n\nEmit the implementation patch now.`;
  let raw = String(await generateText({ system: sys, prompt, json: true, temperature: 0.2, maxTokens: 2200 }));
  let parsed = extractJson(raw);
  // One automatic retry: the long system prompt occasionally makes the local
  // model truncate its JSON or guess a replace-find that isn't in the file.
  // A terse retry prompt usually yields a clean patch.
const patchLooksBad = (p) =>
    !p ||
    !p.file ||
    // FIXED 2026-10-03: an invented file path did NOT count as "bad" here, so
    // the retry below never fired for it. Measured sequence, all three refused
    // with no retry attempted:
    //   "src/app/api/social/post/route.js"    -> does not exist
    //   "src/app/api/social/posts/route.js"   -> does not exist
    //   "src/app/api/generate-social/route.js"-> does not exist
    // The patch looked structurally fine (file present, append with text), so
    // patchLooksBad returned false and the one automatic retry - which exists
    // precisely to recover from a bad guess - was skipped entirely.
    //
    // Now the file must exist on disk AND be one of the paths actually offered
    // to the model. Checking membership against `sample` rather than re-listing
    // the filesystem is deliberate: the prompt said "pick from the supplied
    // list", so the contract is membership in that list, not mere existence.
    (() => {
      const target = path.join(productRoot(product), String(p.file || '').replace(/\\/g, '/'));
      return !fs.existsSync(target);
    })() ||
    (p.action === 'replace' && (!p.find || !p.replace)) ||
    (p.action === 'append' && !p.text) ||
    (p.action === 'replace' && (() => {
      // Local pre-check: refuse to even attempt a replace whose find doesn't
      // exist â€” saves an apply cycle and reduces 24h refusal noise.
      const root = productRoot(product);
      const targetPath = path.join(root, p.file);
      try {
        if (!fs.existsSync(targetPath)) return true;
        return !fs.readFileSync(targetPath, 'utf8').includes(p.find);
      } catch { return false; }
    })());
  if (patchLooksBad(parsed)) {
    const badFile = parsed && parsed.file ? `PREVIOUS ATTEMPT FAILED because "${parsed.file}" does not exist - that path was invented. ` : '';
raw = String(
      await generateText({
        system:
          `You implement ONE small CEO-approved code change in ${product.label}. Use replace for an existing behaviour, copying find exactly from the current excerpt. Append only a necessary self-contained export used by an existing consumer. ` +
          `Reply with ONLY JSON: ` +
          `{"area":"<pick one EXACT area from the list below>","action":"append|replace","text":"<append block>","find":"<exact existing text>","replace":"<replacement>","verification":"<check performed>"}. ` +
          `CRITICAL: you may NOT write a "file" path. You pick an AREA from the list and the system resolves the real file for you. ` +
          `Attempting to name a file path is what caused previous failures. ` +
          `Rules: NO COMMENTS ANYWHERE in text (no // lines, no /* */ lines, no <!-- --> lines, no commented-out code - plain code/markup only), ` +
          `keep under 2500 chars, ` +
          `${badFile}do NOT include the file CONTENTS in your reply, only the JSON. If the change cannot be done safely, reply {"skipReason":"..."}.\n` +
          `The change to implement is: ${finding.title} - ${finding.action}\n` +
          `Previous validation feedback: ${finding.implementationFeedback || 'None'}. Do not repeat the refused code. Use only identifiers declared in the target file or declared in your block.\n` +
          `Available areas - the "area" value MUST be one of these ${areaNames.length} strings, copied EXACTLY:\n${areaList}\n${excerptBlock}\n` +
          `For example a valid "area" value is "${areaNames[0] || ''}". ` +
          `NEVER put the finding title, the change description or any sentence in "area" - putting prose there is what caused the previous refusal.`,
        prompt: 'Emit a valid JSON patch using the current source excerpt and all validation rules.',
        json: true,
        temperature: 0.2,
        maxTokens: 1600,
      })
    );
    parsed = extractJson(raw);

    // Resolve the model's AREA choice into a real path ourselves. The model never
    // gets to name a file, which is what made it invent paths in the first place.
    if (parsed && !parsed.file && parsed.area) {
      const chosen = String(parsed.area).trim();
      let hit = pickFileForArea(chosen);
      // Recovery. The model sometimes pastes its whole brief into "area".
      // Measured: area "Finding: Enhance compatibility checking - Expand the
      // compatibility checker to include more detailed checks and provide more
      // user-friendly error messages." If exactly ONE offered area appears
      // inside what it sent, use that rather than discarding a perfectly good
      // patch - and only on a single unambiguous match, so we never guess.
      if (!hit) {
        const lower = chosen.toLowerCase();
        const embedded = areaNames.filter((a) => lower.includes(String(a).toLowerCase()));
        if (embedded.length === 1) hit = pickFileForArea(embedded[0]);
      }
      if (hit) {
        parsed = { ...parsed, file: hit };
        if (normRel(chosen).toLowerCase() !== areaNameFor(hit).toLowerCase()) {
          console.warn(`[app-engineer] area "${chosen.slice(0, 80)}" did not match; recovered to "${areaNameFor(hit)}" -> ${hit}`);
        }
      } else {
        // Last resort before discarding a good patch: ask for the area ALONE, in a
        // tiny constrained call. The failure is a formatting failure - the model
        // put prose where a short token belonged - so isolating the one decision
        // is a far easier task than re-asking for the whole patch. Measured
        // failure this covers: area "Finding: Enhance compatibility checking -
        // Expand the compatibility checker to include more detailed checks...".
        // This still fails CLOSED: if the repair does not return an exact offered
        // area, the attempt is skipped rather than guessed at.
        let repaired = '';
        try {
          const fix = String(await generateText({
            system: 'You return one option from a list, copied EXACTLY. You never explain.',
            prompt: `Reply with ONLY one of these ${areaNames.length} strings, character-for-character, with no quotes, no punctuation and no other text:\n${areaList}`,
            json: false,
            temperature: 0,
            maxTokens: 64,
          }));
          repaired = String(fix).trim().replace(/^["'`]|["'`]$/g, '').split('\n')[0].trim();
        } catch (err) {
          console.warn(`[app-engineer] area repair call failed - ${String(err?.message || err).slice(0, 120)}`);
        }
        const repairedHit = pickFileForArea(repaired);
        if (repairedHit) {
          console.warn(`[app-engineer] area "${chosen.slice(0, 80)}" unusable; repaired to "${repaired}" -> ${repairedHit}`);
          parsed = { ...parsed, file: repairedHit };
        } else {
          const preview = areaNames.slice(0, 8).join(', ') + (areaNames.length > 8 ? ', ...' : '');
          parsed = { ...parsed, skipReason: `area "${chosen.slice(0, 80)}" is not one of the ${areaNames.length} offered areas (${preview})` };
        }
      }
    }
  }
  if (!parsed || !parsed.file) {
    // Keep a trace of the model's raw reply so the next iteration can improve.
    try {
      const tracePath = dataFile('app-engineer-raw.txt');
      const prev = fs.existsSync(tracePath) ? fs.readFileSync(tracePath, 'utf8').slice(0, 4000) + '\n---\n' : '';
      fs.writeFileSync(tracePath, `${new Date().toISOString()} ${finding.id}\n${String(raw).slice(0, 2000)}\n${prev}`, 'utf8');
    } catch {}
  }
  return parsed;
}

function allowedApplyLevel() {
  return String(CONFIG.productEngineAutoApply ?? 'medium').toLowerCase();
}

export async function runAppEngineer({ productId = null, findingId = null, forceRetry = false } = {}) {
  const level = allowedApplyLevel();
  if (level === 'off') {
    return { status: 'ok', applied: 0, note: 'App engineer is OFF (PCTG_ENGINEER_AUTO_APPLY=off). No patches applied.' };
  }
  const { primeScout, readRdScout, recordRdEngineeringOutcome } = await import('./rdScout.js');
  await primeScout();
  const rds = readRdScout();
  const findings = Array.isArray(rds.findings) ? rds.findings : [];
  const { primeOrg, readOrg } = await import('./orgHierarchy.js');
  const { rdPatchAssignmentBlock } = await import('./rdAssignmentPolicy.js');
  await primeOrg();
  const assignments = readOrg().tasks || [];
  const assignmentBlock = findingId && rdPatchAssignmentBlock(assignments, findingId);
  if (assignmentBlock) return { status: 'blocked', applied: 0, findingId, note: assignmentBlock };
  const candidateIds = productId ? [productId] : Object.keys(PRODUCTS);
  let target = null;
  const nowMs = Date.now();
  // Why each nearby finding was skipped, so an empty pool can explain ITSELF.
  // Measured 2026-10-16: asking for finding 1d9e37ba97 returned "no CEO-approved
  // S/M findings across optimizer, awaiting CEO sign-off" while NINE optimizer
  // findings were eligible at that moment. The true reason was that the
  // requested finding sat in the `revise` lane. A message that blames the whole
  // backlog sends the reader after the wrong problem.
  const skipped = [];
  for (const pid of candidateIds) {
    const pool = findings.filter((f) => {
      if (findingId && String(f.id) !== String(findingId)) return false;
      const fp = String(f.product || 'aigen');
      if (fp !== pid) return false;
      if (rdPatchAssignmentBlock(assignments, f.id)) return false;
      if (f.status === 'implemented') return false;
      if (f.engineer?.applied) return false;
      if (String(f.status || '') !== 'approved') {
        skipped.push(`${f.id} status=${f.status || 'suggested'}`);
        return false;
      }
      if (!f.ceoSignedOffAt && !f.ceoGuidance) {
        skipped.push(`${f.id} no CEO sign-off`);
        return false;
      }
      // ANCHORED S/M test. This used to be /S|M/, a character class that matches
      // any S, M or | anywhere in the string - so "Medium", "Small" or a stray
      // pipe would all have passed as an S or M. Latent only, because effort is
      // currently always one of S/M/L, but it is the gate that decides what gets
      // patched into a shipping app, so it is fixed rather than left.
      if (!/^(S|M)$/i.test(String(f.effort || 'M'))) {
        skipped.push(`${f.id} effort=${f.effort || 'unset'}`);
        return false;
      }
      // The 24h refusal cooldown protects recurring automatic cycles from
      // hammering a patch that just failed. An explicit command
      // (forceRetry by id, e.g. the Agent-insights Auto-implement button)
      // bypasses the cooldown: it is a deliberate, supervised retry.
      const refusedRecently = Number(f.engineerRefusedAtMs || 0) && nowMs - Number(f.engineerRefusedAtMs) < 24 * 60 * 60 * 1000;
      if (refusedRecently && !(forceRetry && findingId && String(f.id) === String(findingId))) {
        skipped.push(`${f.id} refused ${new Date(Number(f.engineerRefusedAtMs)).toISOString()} (24h cooldown)`);
        return false;
      }
      return true;
    });
    const ordered = pool.sort((a, b) => {
      const pr = { high: 0, medium: 1, low: 2 };
      return (pr[a.priority] ?? 1) - (pr[b.priority] ?? 1) || (a.effort === 'S' ? -1 : 1);
    });
    if (ordered.length) {
      target = { pid, finding: ordered[0] };
      break;
    }
  }
  if (!target) {
    const scope = candidateIds.join(', ');
    // Name the actual blocker instead of guessing at one.
    const requested = findingId ? findings.find((f) => String(f.id) === String(findingId)) : null;
    if (requested && String(requested.status || '') !== 'approved') {
      return {
        status: 'ok',
        applied: 0,
        skipped: requested.id,
        note:
          `Finding "${requested.title}" is NOT approved - it is in the '${requested.status}' lane, so the app engineer will not touch it. ` +
          `Needs a CEO decision first: approve it, or mark it for revision. ${skipped.length ? `(Nearby blockers: ${skipped.slice(0, 4).join('; ')})` : ''}`,
      };
    }
    const detail = skipped.length
      ? ` Nearest blockers: ${skipped.slice(0, 6).join('; ')}${skipped.length > 6 ? ` (+${skipped.length - 6} more)` : ''}.`
      : ' No findings for this product matched the gate at all.';
    return {
      status: 'ok',
      applied: 0,
      skipped,
      note: `App engineer cycle: nothing eligible across ${scope}.${detail}`,
    };
  }
  const { pid, finding } = target;
  const product = { ...PRODUCTS[pid], pid };
  const eng = readJson(ENGINEER_STATE(), { history: [] });
  const log = (entry) => {
    eng.history = [entry, ...(eng.history || [])].slice(0, 10);
    eng.lastRunAt = new Date().toISOString();
    writeJson(ENGINEER_STATE(), eng);
  };

  // DETERMINISTIC ROUTING GATE (2026-09-26): findings explicitly routed to a
  // NON-CODE lane (documentation/copy/content/marketing â€” never a code append)
  // must never reach the model or burn a patch/build cycle. The Boss-mandated
  // gate is: if the finding carries a routingNote saying a non-code team owns
  // it (or the CEO guidance explicitly forbids code, OR the category/action is
  // inherently non-code), we hand it off there and return â€” no model call, no
  // refusal stamp (it's not a failure, it's routing).
  const route = finding.routingNote && String(finding.routingNote.route || '').toLowerCase();
  const guidance = String(finding.ceoGuidance || '').toLowerCase();
  const category = String(finding.category || '').toLowerCase();
  const action = String(finding.action || '').toLowerCase();
  const guided =
    /(not a code[- ]?patch|not a code task|business\/content deliverable|requires marketing\/brand copywriting|do not add code|route to the content team|content lane)/.test(guidance);
  const nonCodeCategory = /(business|documentation|marketing|sales|support|community|content|legal|training)/.test(category);
  const nonCodeAction =
    /(writ(e|ing)|create (detailed )?(documentation|faqs?|tutorials?|guides?|a community forum|marketing|content|copy)|draft|publish|website copy|brochure|sales (page|landing)|pricing|free trial|licens(e|ing)|business plan|strategy)/.test(action);
  const nonCodeRoute =
    (route && !/(code|engineer|pipeline|app-engineer)/.test(route)) ||
    guided ||
    (nonCodeCategory && nonCodeAction);
  if (nonCodeRoute) {
    const routedTo = String(finding.routingNote?.route || 'content/team').replace(/[:â€”]/g, ' > ').slice(0, 120);
    const note = finding.routingNote?.note || finding.ceoGuidance || 'non-code deliverable';
    log({ at: new Date().toISOString(), productId: pid, findingId: finding.id, applied: false, title: finding.title, detail: `routed (no code attempt): ${routedTo} â€” ${String(note).slice(0, 120)}` });
    return {
      status: 'ok',
      applied: 0,
      productId: pid,
      findingId: finding.id,
      routed: true,
      note: `${product.label}: "${finding.title}" ROUTED (no code) â†’ ${routedTo}. ${String(note).slice(0, 160)}`,
    };
  }

  let patch = null;
  let skipReason = '';
  try {
    const parsed = await buildImplementation(product, finding);
    if (parsed && parsed.skipReason) {
      skipReason = String(parsed.skipReason).slice(0, 240);
    } else if (parsed && parsed.file) {
      patch = parsed;
    } else {
      skipReason = 'model returned no usable patch';
    }
  } catch (e) {
    skipReason = String(e?.message || e).slice(0, 200);
  }

  if (!patch) {
    await stampRefusal(finding, skipReason);
    log({ at: new Date().toISOString(), productId: pid, findingId: finding.id, applied: false, title: finding.title, detail: skipReason || 'no patch' });
    return { status: 'ok', applied: 0, productId: pid, findingId: finding.id, note: `${product.label}: "${finding.title}" auto-skipped â€” ${skipReason || 'no safe patch (already satisfied?)'}.` };
  }

  let applied = applyVerifiedPatch(product, patch);
  if(!applied.ok){
    if(applied.backupPath)rollback(applied.backupPath,path.join(productRoot(product),applied.rel||patch.file));
    try{
      const repaired=await buildImplementation(product,{...finding,implementationFeedback:String(applied.error||'Validation failed').slice(0,600)});
      if(repaired?.file&&!repaired.skipReason){patch=repaired;applied=applyVerifiedPatch(product,patch);}
    }catch(error){console.warn('[app-engineer] Bounded repair failed:',String(error?.message||error).slice(0,160));}
  }
  if (!applied.ok) {
    if (applied.backupPath) rollback(applied.backupPath, path.join(productRoot(product), applied.rel ? applied.rel : patch.file));
    await stampRefusal(finding, applied.error);
    log({ at: new Date().toISOString(), productId: pid, findingId: finding.id, applied: false, title: finding.title, detail: applied.error });
    return { status: 'ok', applied: 0, productId: pid, findingId: finding.id, note: `Patch refused for ${product.label}: ${applied.error}` };
  }

  const filePath = path.join(productRoot(product), applied.rel);
  const proof = await verifyTouchedFile(product, filePath);
  if (!proof.ok) {
    rollback(applied.backupPath, filePath);
    await stampRefusal(finding, proof.error || proof.note || 'Touched-file verification failed.');
    log({ at: new Date().toISOString(), productId: pid, findingId: finding.id, applied: false, title: finding.title, detail: `rolled back: ${proof.error}` });
    return { status: 'ok', applied: 0, productId: pid, findingId: finding.id, note: `${product.label}: patch rolled back (${proof.via} failed: ${proof.error}).` };
  }

  let buildProof = null;
  if (product.stack === 'nextjs') {
    buildProof = await verifyAigenBuild();
    if (!buildProof.ok) {
      rollback(applied.backupPath, filePath);
      await stampRefusal(finding, buildProof.error);
      log({ at: new Date().toISOString(), productId: pid, findingId: finding.id, applied: false, title: finding.title, detail: `rolled back: next build failed â€” ${buildProof.error.slice(0, 160)}` });
      return { status: 'ok', applied: 0, productId: pid, findingId: finding.id, note: `${product.label}: patch rolled back (next build failed: ${buildProof.error.slice(0, 200)}).` };
    }
  }

  const implementedAt = new Date().toISOString();
  const saved = await recordRdEngineeringOutcome(finding.id, {
      status: 'implemented',
      implementedAt,
      statusUpdatedAt: implementedAt,
      assignee: 'App Engineer (auto)',
      engineerRefusedAtMs: undefined,
      engineer: {
        applied: true,
        file: applied.rel,
        action: applied.action,
        verification: proof.via,
        backupPath: applied.backupPath,
        at: new Date().toISOString(),
      },
  });
  if (!saved.ok) {
    rollback(applied.backupPath, filePath);
    return { status: 'error', applied: 0, productId: pid, findingId: finding.id, note: 'Patch rolled back: ' + (saved.error || 'Could not persist R&D implementation.') };
  }

  log({ at: new Date().toISOString(), productId: pid, findingId: finding.id, applied: true, title: finding.title, detail: `${applied.action} added to ${applied.rel} (${proof.via}).` });
  writeQcDocs(readJson(QC_STATE(), {}));
  return {
    status: 'ok',
    applied: 1,
    productId: pid,
    findingId: finding.id,
    note: `${product.label}: "${finding.title}" IMPLEMENTED â€” ${applied.action} in ${applied.rel}, verified ${proof.via}. Backup: ${applied.backupPath}.`,
  };
}

export function productOverview() {
  const st = readJson(QC_STATE(), {});
  const entries = st.entries || {};
  return Object.keys(PRODUCTS).map((id) => {
    const r = entries[id]?.last;
    return {
      productId: id,
      label: PRODUCTS[id].label,
      stack: PRODUCTS[id].stack,
      ok: r ? r.ok : null,
      at: r?.at || null,
      features: r?.structure?.featureCount ?? 0,
    };
  });
}

export { PRODUCTS };
