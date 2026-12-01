import { receiveKnowledgeUpload } from '@/lib/knowledgeUploadServer';
import { NextResponse } from 'next/server';
import { mkdir, writeFile, unlink } from 'fs/promises';
import fs from 'node:fs';
import path from 'path';
import {
  readBrandKit,
  addBrandAsset,
  removeBrandAsset,
  updateBrandAsset,
  updateBrandVertical,
  primeBrandKit,
  flushBrandKit,
  BRAND_KIT_CATEGORIES,
  BRAND_KIT_VERTICALS,
} from '@/lib/brandKit';

export const dynamic = 'force-dynamic';

const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.ico']);
const MAX_FILE_SIZE = 50 * 1024 * 1024;
const KIND_DIRS = { logos: 'logos', images: 'images', overlays: 'overlays' };

function safeExt(name) {
  const ext = path.extname(name || '').toLowerCase();
  return IMAGE_EXT.has(ext) ? ext : '.png';
}

// Flag uploaded assets whose backing file is no longer on disk, so the UI shows
// a placeholder instead of requesting a URL that 404s.
function markMissingFiles(kit) {
  const verticals = kit?.verticals || {};
  for (const v of Object.values(verticals)) {
    const assets = v?.assets || {};
    for (const arr of Object.values(assets)) {
      if (!Array.isArray(arr)) continue;
      for (const a of arr) {
        if (a && typeof a.url === 'string' && a.url.startsWith('/uploads/')) {
          try {
            a.fileMissing = !fs.existsSync(path.join(process.cwd(), 'public', a.url.replace(/^\/+/, '')));
          } catch {
            a.fileMissing = true;
          }
        }
      }
    }
  }
  return kit;
}

export async function GET(request) {
  // Prime before the synchronous read, or this serves an empty default kit from
  // a warm /tmp while Neon holds the real one - which looks like a wiped kit.
  await primeBrandKit();
  const { searchParams } = new URL(request.url);
  const vertical = searchParams.get('vertical') || null;
  const validV = BRAND_KIT_VERTICALS.some((v) => v.id === vertical);
  const kit = markMissingFiles(readBrandKit());
  if (vertical && !validV) {
    return NextResponse.json({ error: `Unknown vertical. Valid: ${BRAND_KIT_VERTICALS.map((v) => v.id).join(', ')}` }, { status: 400 });
  }
  if (vertical) {
    return NextResponse.json({ verticals: [kit.verticals[vertical]], verticalsMeta: BRAND_KIT_VERTICALS });
  }
  return NextResponse.json({ kit, verticalsMeta: BRAND_KIT_VERTICALS });
}

export async function POST(request) {
  // Same reason as the GET: a mutation on an unprimed cache writes a default
  // kit over the real one.
  await primeBrandKit();
  try {
    const contentType = request.headers.get('content-type') || '';

    // ── multipart: logo / image / overlay upload ───────────────────────────
    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const vertical = form.get('vertical') || '';
      const kind = form.get('kind') || '';
      const upload = await receiveKnowledgeUpload(form, 'brand-kit');
      if (upload.pending) return NextResponse.json({ ok: true, pending: true });
      const files = upload.files;
      const note = form.get('note') || '';
      const name = form.get('name') || '';

      if (!BRAND_KIT_VERTICALS.some((v) => v.id === vertical)) {
        return NextResponse.json({ error: `Unknown vertical: ${vertical}` }, { status: 400 });
      }
      if (!['logos', 'images', 'overlays'].includes(kind)) {
        return NextResponse.json({ error: 'Upload kind must be logos, images or overlays.' }, { status: 400 });
      }
      if (!files || files.length === 0) {
        return NextResponse.json({ error: 'No files provided.' }, { status: 400 });
      }

      const uploadRoot = path.join(process.cwd(), 'public', 'uploads', 'brandkit', vertical, KIND_DIRS[kind]);
      await mkdir(uploadRoot, { recursive: true });
      const added = [];

      for (const file of files) {
        if (!(file instanceof File)) continue;
        if (file.size > MAX_FILE_SIZE) {
          added.push({ error: `${file.name} too large (max 50MB)` });
          continue;
        }
        const buf = Buffer.from(await file.arrayBuffer());
        const safeBase = (name || path.basename(file.name, path.extname(file.name))).replace(/[^a-zA-Z0-9._-]/g, '_');
        const filename = `${Date.now()}-${safeBase}${safeExt(file.name)}`;
        const dest = path.join(uploadRoot, filename);
        await writeFile(dest, buf);
        const item = addBrandAsset({
          vertical,
          kind,
          name: name || path.basename(file.name, path.extname(file.name)).replace(/[-_]+/g, ' ').trim(),
          note,
          url: `/uploads/brandkit/${vertical}/${KIND_DIRS[kind]}/${filename}`,
          mimeType: file.type || '',
          size: file.size,
        });
        added.push(item);
      }
      // Awaited before responding. A fire-and-forget write on Vercel can be
      // killed the moment the response returns, and the brand kit is the QC gate
      // for all customer-facing output - losing it silently is unacceptable.
      const persisted = await flushBrandKit();
      return NextResponse.json({
        ok: persisted.ok !== false,
        entries: added,
        ...(persisted.ok === false ? { persistenceError: persisted.error } : {}),
      });
    }

    // ── JSON: text asset (tagline / hashtag / style / scenario) ───────────
    const body = await request.json();
    const { vertical, kind, text, name, note, format } = body || {};

    if (!BRAND_KIT_VERTICALS.some((v) => v.id === vertical)) {
      return NextResponse.json({ error: `Unknown vertical: ${vertical}` }, { status: 400 });
    }
    if (!BRAND_KIT_CATEGORIES.includes(kind)) {
      return NextResponse.json({ error: `Unknown kind: ${kind}` }, { status: 400 });
    }
    if (['logos', 'images', 'overlays'].includes(kind)) {
      return NextResponse.json({ error: 'Logos, images and overlays must be uploaded as files (multipart).' }, { status: 400 });
    }
    if (!text || !String(text).trim()) {
      return NextResponse.json({ error: 'text is required for taglines, hashtags, styles and scenarios.' }, { status: 400 });
    }
    const item = addBrandAsset({ vertical, kind, name, text: String(text).trim(), note, format: kind === 'scenarios' ? format : '' });
    const persisted = await flushBrandKit();
    return NextResponse.json({
      ok: persisted.ok !== false,
      entry: item,
      ...(persisted.ok === false ? { persistenceError: persisted.error } : {}),
    });
  } catch (error) {
    return NextResponse.json({ error: `Brand kit add failed: ${error.message}` }, { status: 500 });
  }
}

export async function PATCH(request) {
  await primeBrandKit();
  try {
    const body = await request.json();
    const { vertical, id, kind, name, description, note, text, format } = body || {};

    if (!BRAND_KIT_VERTICALS.some((v) => v.id === vertical)) {
      return NextResponse.json({ error: `Unknown vertical: ${vertical}` }, { status: 400 });
    }

    // Per-asset update: edit the comment/usage note, name, text or format on
    // any brand kit item (logos, images, overlays, taglines, hashtags, styles,
    // scenarios).
    if (id) {
      if (!kind || !BRAND_KIT_CATEGORIES.includes(kind)) {
        return NextResponse.json({ error: 'kind is required when updating an asset.' }, { status: 400 });
      }
      if (note === undefined && name === undefined && text === undefined && format === undefined) {
        return NextResponse.json({ error: 'Provide at least one of note, name, text or format to update.' }, { status: 400 });
      }
      const res = updateBrandAsset(vertical, kind, id, { name, note, text, format });
      if (!res.ok) return NextResponse.json({ error: res.error || 'Asset not found.' }, { status: 404 });
      const persisted = await flushBrandKit();
      return NextResponse.json({
        ok: persisted.ok !== false,
        entry: res.item,
        ...(persisted.ok === false ? { persistenceError: persisted.error } : {}),
      });
    }

    // Vertical meta update (name / description)
    const updated = updateBrandVertical(vertical, { name, description });
    const persisted = await flushBrandKit();
    return NextResponse.json({
      ok: persisted.ok !== false,
      vertical: updated,
      ...(persisted.ok === false ? { persistenceError: persisted.error } : {}),
    });
  } catch (error) {
    return NextResponse.json({ error: `Brand kit update failed: ${error.message}` }, { status: 500 });
  }
}

export async function DELETE(request) {
  await primeBrandKit();
  try {
    const { searchParams } = new URL(request.url);
    const vertical = searchParams.get('vertical') || '';
    const kind = searchParams.get('kind') || '';
    const id = searchParams.get('id') || '';

    if (!BRAND_KIT_VERTICALS.some((v) => v.id === vertical)) {
      return NextResponse.json({ error: `Unknown vertical: ${vertical}` }, { status: 400 });
    }
    if (!BRAND_KIT_CATEGORIES.includes(kind)) {
      return NextResponse.json({ error: `Unknown kind: ${kind}` }, { status: 400 });
    }
    if (!id) return NextResponse.json({ error: 'Missing id.' }, { status: 400 });

    // Best-effort removal of the file on disk too (silently keep going if the path is odd)
    const kit = readBrandKit();
    const asset = kit.verticals[vertical]?.assets?.[kind]?.find((a) => a.id === id);
    if (asset?.url && asset.url.startsWith('/uploads/brandkit/')) {
      try {
        await unlink(path.join(process.cwd(), 'public', asset.url));
      } catch {}
    }

    const res = removeBrandAsset(vertical, kind, id);
    if (!res.ok) return NextResponse.json({ error: 'Asset not found.' }, { status: 404 });
    const persisted = await flushBrandKit();
    return NextResponse.json({
      ok: persisted.ok !== false,
      ...(persisted.ok === false ? { persistenceError: persisted.error } : {}),
    });
  } catch (error) {
    return NextResponse.json({ error: `Brand kit delete failed: ${error.message}` }, { status: 500 });
  }
}