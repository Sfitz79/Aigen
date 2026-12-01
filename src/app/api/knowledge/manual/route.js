import { receiveKnowledgeUpload } from '@/lib/knowledgeUploadServer';
import { NextResponse } from 'next/server';
import { readFile, writeFile, mkdir } from 'fs/promises';
import path from 'path';
import { addManualEntry, removeManualEntry, readManualBrain, primeKnowledge, flushKnowledge } from '@/lib/knowledge';

export const dynamic = 'force-dynamic';

const UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads', 'brain');
const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.html', '.htm', '.csv', '.xml', '.log', '.pub', '.json', '.js', '.ts', '.jsx', '.tsx', '.css', '.py', '.yaml', '.yml', '.toml', '.ini', '.cfg']);
const IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.svg', '.bmp', '.ico']);
const VIDEO_EXT = new Set(['.mp4', '.mov', '.mkv', '.webm', '.avi', '.m4v', '.wmv']);
const MAX_FILE_SIZE = 50 * 1024 * 1024;

function stripHtml(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function detectType(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (IMAGE_EXT.has(ext)) return 'image';
  if (VIDEO_EXT.has(ext)) return 'video';
  if (TEXT_EXT.has(ext)) return 'file';
  return 'file';
}

async function extractTextFromBuffer(buf, ext) {
  if (TEXT_EXT.has(ext)) {
    const text = buf.toString('utf8');
    if (ext === '.html' || ext === '.htm') return stripHtml(text).slice(0, 5000);
    return text.replace(/\s+/g, ' ').trim().slice(0, 5000);
  }
  return '';
}

async function fetchUrlContent(url) {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(20000),
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; aigen-brain/1.0)', accept: 'text/html,application/xhtml+xml,text/plain' },
      redirect: 'follow',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html') || contentType.includes('xhtml')) {
      const html = await res.text();
      return stripHtml(html).slice(0, 5000);
    }
    if (contentType.includes('text/')) {
      return (await res.text()).slice(0, 5000);
    }
    return `[Binary content: ${contentType}]`;
  } catch (err) {
    return `[Failed to fetch: ${String(err?.message || err)}]`;
  }
}

/**
 * Wrap a success response with the durable-write outcome.
 *
 * Every mutating branch of this route used to return as soon as it had written the
 * local file, so on Vercel a manual entry was accepted, shown in the UI, and gone
 * on the next cold start. A helper rather than six separate flush calls because
 * six call sites is six chances to forget the seventh - which is exactly how this
 * route lost the other five stores.
 */
async function persisted(body, status) {
  const saved = await flushKnowledge();
  return NextResponse.json({ ...body, persisted: saved }, status ? { status } : undefined);
}

export async function GET() {
  await primeKnowledge();
  const entries = readManualBrain();
  return NextResponse.json({ entries });
}

export async function POST(request) {
  await primeKnowledge();
  try {
    const contentType = request.headers.get('content-type') || '';

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const upload = await receiveKnowledgeUpload(form, 'manual');
      if (upload.pending) return NextResponse.json({ ok: true, pending: true });
      const files = upload.files;
      const titleOverride = form.get('title') || '';
      const descriptionOverride = form.get('description') || '';

      if (!files || files.length === 0) {
        return NextResponse.json({ error: 'No files provided.' }, { status: 400 });
      }

      await mkdir(UPLOAD_DIR, { recursive: true });
      const added = [];

      for (const file of files) {
        if (!(file instanceof File)) continue;
        if (file.size > MAX_FILE_SIZE) {
          added.push({ name: file.name, error: `File too large (max ${MAX_FILE_SIZE / 1024 / 1024}MB)` });
          continue;
        }

        const ext = path.extname(file.name).toLowerCase();
        const type = detectType(file.name);
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const filename = `${Date.now()}-${safeName}`;
        const dest = path.join(UPLOAD_DIR, filename);
        const buf = Buffer.from(await file.arrayBuffer());
        await writeFile(dest, buf);

        const title = titleOverride || path.basename(file.name, ext).replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
        let content = '';
        if (type === 'file') content = await extractTextFromBuffer(buf, ext);
        else if (type === 'image') content = descriptionOverride || `Image file: ${file.name}`;
        else if (type === 'video') content = descriptionOverride || `Video file: ${file.name}`;

        const entry = addManualEntry({
          type,
          title,
          name: file.name,
          content,
          description: descriptionOverride || '',
          url: `/uploads/brain/${filename}`,
          mimeType: file.type || '',
          size: file.size,
        });
        added.push(entry);
      }

      return persisted({ ok: true, entries: added });
    }

    const body = await request.json();
    const { type, url, title, content, description } = body;

    if (type === 'url' && url) {
      const fetchedContent = await fetchUrlContent(url);
      const entry = addManualEntry({
        type: 'url',
        title: title || url,
        url,
        content: fetchedContent,
        description: description || '',
      });
      return persisted({ ok: true, entry });
    }

    if (type === 'text') {
      const entry = addManualEntry({
        type: 'text',
        title: title || 'Note',
        content: content || '',
        description: description || '',
      });
      return persisted({ ok: true, entry });
    }

    if (type === 'folder' && content) {
      const entry = addManualEntry({
        type: 'folder',
        title: title || 'Folder notes',
        content,
        description: description || '',
      });
      return persisted({ ok: true, entry });
    }

    return NextResponse.json({ error: 'Invalid request. Send multipart/form-data with files, or JSON with type=url|text|folder.' }, { status: 400 });
  } catch (error) {
    return NextResponse.json({ error: `Manual upload failed: ${error.message}` }, { status: 500 });
  }
}

export async function DELETE(request) {
  await primeKnowledge();
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing id parameter.' }, { status: 400 });
    const removed = removeManualEntry(id);
    if (!removed) return NextResponse.json({ error: 'Entry not found.' }, { status: 404 });
    return persisted({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: `Delete failed: ${error.message}` }, { status: 500 });
  }
}
