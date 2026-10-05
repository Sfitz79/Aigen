import fs from 'node:fs';
import path from 'node:path';
import { NextResponse } from 'next/server';
import { requireAuth } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

/**
 * Streams a local video to the browser so the TikTok panel can preview it and
 * read its real duration BEFORE anything is uploaded (guideline 5a / 1c).
 *
 * WHY THIS EXISTS. The panel takes a server-side file path. The only other
 * route that served local media, /api/media, is hard-wired to
 * public/generated and returns the WHOLE file with no Range support — so a
 * clip anywhere else previewed as a dead box, and a browser asked to scrub a
 * 40MB body it could not seek. Without a working preview the duration check
 * could not run at all, and the duration check is an audit item.
 *
 * SAFETY. Auth-gated like everything else under /api (enforced by src/proxy.js,
 * deliberately not widened here). The path is resolved and then re-checked
 * against the project root: a resolved path outside it is refused, so this
 * cannot be turned into a read of /etc/passwd or of a .env sitting above the
 * repo. Only video extensions are served.
 */

const VIDEO_TYPES = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
};

/**
 * Resolves a requested preview path to an absolute path inside the project.
 * Exported so scripts/verify-tiktok-ux.mjs can prove the traversal refusal
 * against the real function instead of a reimplementation of it.
 *
 * @returns {{ ok: true, abs: string, type: string } | { ok: false, status: number, error: string }}
 */
export function resolvePreviewFile(raw, root = process.cwd()) {
  const input = String(raw || '');
  if (!input.trim()) return { ok: false, status: 400, error: 'A video path is required.' };

  // Containment is checked FIRST, before the extension allowlist, so the
  // boundary is enforced on every request rather than only on the ones that
  // happen to look like a video. The extension check is a second gate, not the
  // first one.
  const base = path.resolve(root);
  const abs = path.resolve(base, input);
  // path.relative returns a path starting with '..' when the target escapes the
  // root, which is the check that matters — startsWith on the joined string
  // would be fooled by a sibling directory with the root as a name prefix.
  const rel = path.relative(base, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    return { ok: false, status: 403, error: 'Refusing to preview a file outside the project.' };
  }

  const type = VIDEO_TYPES[path.extname(abs).toLowerCase()];
  if (!type) return { ok: false, status: 400, error: 'That file type cannot be previewed.' };

  return { ok: true, abs, type };
}

export async function GET(request) {
  const authError = await requireAuth(request);
  if (authError) return authError;

  const resolved = resolvePreviewFile(new URL(request.url).searchParams.get('path'));
  if (!resolved.ok) return new NextResponse(resolved.error, { status: resolved.status });
  const { abs, type } = resolved;

  let stat;
  try {
    stat = fs.statSync(abs);
  } catch {
    return new NextResponse('That video does not exist on this server.', { status: 404 });
  }
  if (!stat.isFile() || stat.size === 0) {
    return new NextResponse('That video is empty.', { status: 404 });
  }

  const total = stat.size;
  const range = request.headers.get('range');
  const match = range && /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  let start = 0;
  let end = total - 1;
  let status = 200;

  if (match) {
    const [, rawStart, rawEnd] = match;
    if (rawStart) start = Number(rawStart);
    if (rawEnd) end = Number(rawEnd);
    if (rawStart && !rawEnd) end = total - 1;
    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      return new NextResponse(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
    }
    end = Math.min(end, total - 1);
    status = 206;
  }

  const stream = fs.createReadStream(abs, { start, end });
  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=60',
    'Content-Length': String(end - start + 1),
  };
  if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${total}`;

  return new NextResponse(stream, { status, headers });
}
