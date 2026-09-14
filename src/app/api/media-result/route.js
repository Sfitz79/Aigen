import { NextResponse } from 'next/server';
import { getHistory, extractFiles } from '@/lib/comfy';

export async function GET(request) {
  const promptId = new URL(request.url).searchParams.get('prompt_id');
  if (!promptId) return NextResponse.json({ error: 'Missing prompt_id' }, { status: 400 });

  try {
    const history = await getHistory(promptId);
    const entry = history?.[promptId];
    if (!entry) return NextResponse.json({ done: false, files: [], transient: false });

    const files = extractFiles(entry);
    const status = entry.status || {};
    const done = status.completed === true || status.status_str === 'success' || status.status_str === 'error';
    const error =
      status.status_str === 'error'
        ? (status.messages?.map((m) => m?.[1]?.message ?? JSON.stringify(m?.[1])).filter(Boolean).join('; ') ||
          'Workflow failed. Check the ComfyUI console.')
        : null;

    return NextResponse.json({ done, files, error, transient: false });
  } catch {
    // ComfyUI busy, still loading, or briefly unreachable — keep polling, don't error out
    return NextResponse.json({ done: false, files: [], error: null, transient: true });
  }
}
