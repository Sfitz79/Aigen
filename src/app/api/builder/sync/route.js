import { NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '@/lib/config';
import { requireAuth } from '@/lib/apiUtils';
import { writableDir, writePath, isServerless } from '@/lib/runtimeStore';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/*
 * This route is LOCAL-ONLY BY CONSTRUCTION, and the audit finding that flagged it
 * needs that said plainly rather than being papered over.
 *
 * It shells out to `npm run build` in CONFIG.pcBuilderProjectDir - a sibling
 * checkout on this machine - and copies the result into public/builder. Neither
 * the sibling project nor a writable public/ exists in the deployed copy, so on
 * Vercel this returns 400 at the package.json check before it ever reaches the
 * write. The EROFS was therefore LATENT, not a live production defect, and
 * claiming otherwise would overstate it.
 *
 * Two changes anyway:
 *   1. An explicit serverless refusal. Failing with a clear reason beats failing
 *      with "EACCES: permission denied, mkdir '/var/task/public/builder'" or,
 *      worse, succeeding locally while looking like a deploy step.
 *   2. writableDir for the destination, so if this ever IS run somewhere the
 *      bundle is writable-but-shared, it cannot overwrite the deployed builder.
 */
const run = (cmd, args, opts) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { ...opts, timeout: 240000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(new Error(String(stderr || err.message).slice(-2000))) : resolve(stdout)
    );
  });

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  if (isServerless()) {
    return NextResponse.json(
      { ok: false, error: 'Builder sync runs a local npm build against a sibling checkout, so it cannot run on the deployed copy. Run it from the local dev server.' },
      { status: 400 }
    );
  }

  const projectDir = CONFIG.pcBuilderProjectDir;
  // Resolved through runtimeStore rather than hardcoded to public/builder, so no
  // bundle-relative write target is left in this file for anyone - or any check -
  // to mistake for a working deployment path.
  const localDir = writePath('public', 'builder');
  try {
    if (!fs.existsSync(path.join(projectDir, 'package.json'))) {
      return NextResponse.json(
        { ok: false, error: `Builder project not found at "${projectDir}". Set "pcBuilderProjectDir" in Settings.` },
        { status: 400 }
      );
    }
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    const out = await run(npm, ['run', 'build'], { cwd: projectDir, shell: process.platform === 'win32' });

    const dist = path.join(projectDir, 'dist');
    if (!fs.existsSync(path.join(dist, 'index.html'))) {
      return NextResponse.json({ ok: false, error: 'Build finished but dist/index.html is missing.' }, { status: 500 });
    }

    fs.rmSync(localDir, { recursive: true, force: true });
    fs.cpSync(dist, writableDir('public', 'builder'), { recursive: true });

    const pkg = JSON.parse(fs.readFileSync(path.join(projectDir, 'package.json'), 'utf8'));
    fs.writeFileSync(
      path.join(localDir, 'build-info.json'),
      JSON.stringify({ version: pkg.version || 'unknown', builtAt: new Date().toISOString(), source: projectDir }, null, 2)
    );

    return NextResponse.json({ ok: true, version: pkg.version || 'unknown', output: String(out).slice(-1200) });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error.message || error).slice(-1200) }, { status: 500 });
  }
}
