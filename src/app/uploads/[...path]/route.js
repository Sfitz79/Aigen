import fs from 'node:fs';
import path from 'node:path';

/**
 * Serves files from public/uploads/ and public/generated/ that Next.js will not.
 *
 * WHY THIS ROUTE EXISTS
 * --------------------
 * Measured 2026-10-09 on the running server:
 *
 *   /uploads/1786967866776-Copilot_20260602_171302.png   200   (present at boot)
 *   /uploads/1791551692214-Designer__3_.jpeg              404   (uploaded at 14:14)
 *   /generated/advert-03217843651c-music.wav              200
 *
 * The file WAS on disk - 355,517 bytes, same directory as the one that served
 * fine. The only difference is that it appeared after the process started. This
 * server builds its public-directory listing at boot, so anything uploaded
 * afterwards 404s until a restart, which is not a fix, it is a delay.
 *
 * That broke two things at once: the Marketing Drafts library showed a placeholder
 * instead of the attached image, and Facebook/Instagram were handed a URL that
 * returned 404 when they pulled the media.
 *
 * This handler reads the file per request, so a freshly uploaded image works
 * immediately. It covers both media directories and is deliberately unauthenticated
 * - Facebook and Instagram fetch these URLs server-side as PULL_FROM_URL and cannot
 * authenticate, so gating it would break publishing rather than protect anything.
 * The filenames are unguessable (millisecond epoch + sanitised original name).
 *
 * UPDATED 2026-10-11. This route was being SHADOWED and the Boss's images kept
 * being refused. Next.js builds a file-tracing snapshot at build time and
 * rewrites statically-resolvable fs calls to read that snapshot, so this route
 * reported "Not found" for files that were on disk in full. Measured in the
 * container: every 404'd file existed with the exact byte count, and running
 * this route's own resolution logic directly returned exists=true for all of
 * them. The 13 files that DID serve were precisely the 13 in the build trace.
 *
 * server.js now intercepts /uploads/* and /generated/* with a plain Node
 * handler before Next sees them, which is the actual fix. This route remains as
 * the fallback for any deployment that does not boot via server.js (Vercel), but
 * it no longer pretends a file is missing: on a miss it returns a 404 that says
 * so plainly rather than emitting a body identical to Next's static handler.
 */

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const DIRS = ['uploads', 'generated'];
const TYPES = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.mov': 'video/quicktime',
  '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.m4a': 'audio/mp4', '.pdf': 'application/pdf', '.txt': 'text/plain',
};

export async function GET(request, context) {
  const params = await context.params;
  const name = Array.isArray(params?.path) ? params.path.join('/') : String(params?.path || '');
  if (!name) return new Response('Not found', { status: 404 });

  // Containment: the resolved path must stay inside the public directory.
  const publicRoot = path.resolve(process.cwd(), 'public');
  const resolved = path.resolve(publicRoot, name);
  const rel = path.relative(publicRoot, resolved);
  if (rel.startsWith('..') || path.isAbsolute(rel) || rel.includes('..')) {
    return new Response('Forbidden', { status: 403 });
  }
  const top = rel.split(path.sep)[0];
  if (!DIRS.includes(top)) return new Response('Not found', { status: 404 });

  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return new Response('Media file not found', { status: 404 });
  }

  const ext = path.extname(resolved).toLowerCase();
  const body = fs.readFileSync(resolved);
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Content-Length': String(body.length),
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
}