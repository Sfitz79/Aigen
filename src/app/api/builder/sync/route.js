import { NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '@/lib/config';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';
export const maxDuration = 300;

const run = (cmd, args, opts) =>
  new Promise((resolve, reject) => {
    execFile(cmd, args, { ...opts, timeout: 240000, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) =>
      err ? reject(new Error(String(stderr || err.message).slice(-2000))) : resolve(stdout)
    );
  });

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  const projectDir = CONFIG.pcBuilderProjectDir;
  const localDir = path.join(process.cwd(), 'public', 'builder');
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
    fs.cpSync(dist, localDir, { recursive: true });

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
