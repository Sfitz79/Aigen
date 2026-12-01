import { mkdir, readFile, writeFile, readdir, stat, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const CHUNK_BYTES = 2 * 1024 * 1024;
const MAX_BYTES = 50 * 1024 * 1024;
const MAX_AGE = 60 * 60 * 1000;
const ROOT = path.join(os.tmpdir(), 'aigen-knowledge-chunks');

// Only called by authenticated knowledge routes. No paths or filenames from the
// request are used to select filesystem locations.
export async function receiveKnowledgeUpload(form, scope) {
  if (!form.has('uploadId')) return { files: form.getAll('files') };
  const uploadId = String(form.get('uploadId'));
  const index = Number(form.get('chunkIndex')); const count = Number(form.get('chunkCount'));
  const size = Number(form.get('fileSize')); const name = String(form.get('fileName') || '');
  const type = String(form.get('fileType') || ''); const chunk = form.get('chunk');
  if (!/^[a-f0-9-]{36}$/i.test(uploadId) || !Number.isInteger(index) || !Number.isInteger(count)
      || count < 2 || count > 25 || index < 0 || index >= count
      || !Number.isInteger(size) || size <= CHUNK_BYTES || size > MAX_BYTES
      || count !== Math.ceil(size / CHUNK_BYTES) || !name || name.length > 1024
      || !(chunk instanceof File) || chunk.size !== Math.min(CHUNK_BYTES, size - index * CHUNK_BYTES)) {
    throw new Error('Invalid upload piece or file exceeds the 50 MB limit.');
  }
  await mkdir(ROOT, { recursive: true });
  // Abandoned uploads are temporary and expire; only remove our hashed folders.
  for (const item of await readdir(ROOT, { withFileTypes: true })) {
    if (!item.isDirectory() || !/^[a-f0-9]{64}$/.test(item.name)) continue;
    const candidate = path.join(ROOT, item.name);
    if (Date.now() - (await stat(candidate)).mtimeMs > MAX_AGE) await rm(candidate, { recursive: true, force: true });
  }
  const key = createHash('sha256').update(scope + ':' + uploadId).digest('hex');
  const directory = path.join(ROOT, key);
  const metadata = JSON.stringify({ count, size, name, type, vertical: form.get('vertical'), kind: form.get('kind'), title: form.get('title'), description: form.get('description'), note: form.get('note') });
  if (index === 0) {
    await mkdir(directory, { recursive: false });
    await writeFile(path.join(directory, 'meta.json'), metadata);
  } else if (await readFile(path.join(directory, 'meta.json'), 'utf8') !== metadata) {
    throw new Error('Upload details changed. Please upload the file again.');
  }
  if (index > 0) await stat(path.join(directory, String(index - 1)));
  await writeFile(path.join(directory, String(index)), Buffer.from(await chunk.arrayBuffer()));
  if (index < count - 1) return { pending: true, files: [] };
  try {
    const buffers = [];
    for (let n = 0; n < count; n++) buffers.push(await readFile(path.join(directory, String(n))));
    const buffer = Buffer.concat(buffers);
    if (buffer.length !== size) throw new Error('Upload is incomplete. Please try again.');
    return { files: [new File([buffer], name, { type })] };
  } finally { await rm(directory, { recursive: true, force: true }); }
}
