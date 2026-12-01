// Keep multipart requests below the public forwarder's 4.5 MB body limit.
export const KNOWLEDGE_CHUNK_BYTES = 2 * 1024 * 1024;
export const KNOWLEDGE_MAX_FILE_BYTES = 50 * 1024 * 1024;

export async function readKnowledgeResponse(response) {
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch {
    const message = response.status === 413
      ? 'The upload was rejected because the request is too large. Reload the page to use the smaller upload requests.'
      : response.status === 502 || response.status === 504
        ? 'The studio connection failed while processing the request. Please try again.'
        : response.status === 401 || response.status === 403
          ? 'Your session has expired. Please sign in again.'
          : `The server returned an unexpected response (HTTP ${response.status}). Please try again.`;
    return { error: message };
  }
  if (!data || typeof data !== 'object') return { error: 'The server returned an invalid response.' };
  if (!response.ok && !data.error) return { ...data, error: `Request failed (HTTP ${response.status}).` };
  return data;
}

export async function uploadKnowledgeFiles(url, files, fields = {}, onProgress) {
  const entries = []; const errors = [];
  for (const file of Array.from(files)) {
    if (file.size > KNOWLEDGE_MAX_FILE_BYTES) { errors.push(`${file.name}: maximum file size is 50 MB`); continue; }
    const count = Math.max(1, Math.ceil(file.size / KNOWLEDGE_CHUNK_BYTES));
    const uploadId = crypto.randomUUID();
    try {
      for (let index = 0; index < count; index++) {
        const form = new FormData();
        for (const [key, value] of Object.entries(fields)) form.append(key, value);
        if (count === 1) form.append('files', file);
        else {
          form.append('uploadId', uploadId); form.append('chunkIndex', String(index));
          form.append('chunkCount', String(count)); form.append('fileSize', String(file.size));
          form.append('fileName', file.name); form.append('fileType', file.type);
          form.append('chunk', file.slice(index * KNOWLEDGE_CHUNK_BYTES, (index + 1) * KNOWLEDGE_CHUNK_BYTES), 'chunk.bin');
        }
        onProgress?.(`Uploading ${file.name} (${index + 1}/${count})`);
        const data = await readKnowledgeResponse(await fetch(url, { method: 'POST', body: form }));
        if (data.error) throw new Error(data.error);
        if (index < count - 1) {
          if (data.pending !== true) throw new Error('The studio has not enabled large uploads yet. Reload after the update completes.');
        } else {
          for (const entry of data.entries || []) {
            if (entry.error) errors.push(`${file.name}: ${entry.error}`); else entries.push(entry);
          }
          if (!Array.isArray(data.entries)) throw new Error('The server did not confirm that this file was saved.');
        }
      }
    } catch (error) { errors.push(`${file.name}: ${error.message || error}`); }
  }
  return { entries, errors };
}
