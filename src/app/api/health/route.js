import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';

export const dynamic = 'force-dynamic';

async function ping(url, timeout = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET() {
  const [ollama, comfy] = await Promise.all([
    ping(`${CONFIG.ollamaUrl}/api/tags`),
    ping(`${CONFIG.comfyUrl}/system_stats`),
  ]);
  return NextResponse.json({ ollama, comfy }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
}
