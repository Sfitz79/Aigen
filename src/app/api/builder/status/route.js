import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from '@/lib/config';

export const dynamic = 'force-dynamic';

function readJson(p) {
  try {
    return JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

export async function GET() {
  const projectDir = CONFIG.pcBuilderProjectDir;
  const localDir = path.join(process.cwd(), 'public', 'builder');
  const pkg = readJson(path.join(projectDir, 'package.json'));
  const info = readJson(path.join(localDir, 'build-info.json'));
  const indexExists = fs.existsSync(path.join(localDir, 'index.html'));
  return NextResponse.json({
    projectDir,
    projectExists: !!pkg,
    projectVersion: pkg?.version || null,
    embedded: indexExists,
    buildInfo: info || null,
    upToDate: !!(info && pkg && info.version === pkg.version),
  });
}
