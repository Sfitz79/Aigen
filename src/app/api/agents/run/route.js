import { NextResponse } from 'next/server';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

function runCommand(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd: process.cwd(), timeout: 180000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(String(stderr || error.message || 'Command failed')));
        return;
      }
      resolve(String(stdout || '').trim());
    });
  });
}

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;

  try {
    const body = await request.json().catch(() => ({}));
    const name = String(body?.agent || '').trim();
    const topic = String(body?.topic || '').trim();
    if (!name) {
      return NextResponse.json({ ok: false, error: 'An agent name is required.' }, { status: 400 });
    }
    if (!topic) {
      return NextResponse.json({ ok: false, error: 'A topic is required.' }, { status: 400 });
    }

    const platforms = Array.isArray(body?.platforms) && body.platforms.length
      ? body.platforms
      : ['tiktok', 'instagram', 'youtube'];

    const script = path.join(process.cwd(), 'src', 'lib', 'run_social.js');
    const nodeBin = process.platform === 'win32' ? 'node.exe' : 'node';
    const args = [
      script,
      '--agent',
      name,
      '--topic',
      topic,
      '--platforms',
      body?.platforms === 'all' ? 'all' : platforms.join(','),
    ];

    if (body?.dryRun !== false) args.push('--dry-run');
    if (body?.publish) args.push('--publish');

    const output = await runCommand(nodeBin, args);
    return NextResponse.json({ ok: true, output, agent: name, topic, platforms });
  } catch (error) {
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 500 });
  }
}
