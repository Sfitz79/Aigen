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
    return false
  } finally {
    clearTimeout(timer);
  }
}

/**
 * ComfyUI needs TWO probes, not one.
 *
 * MEASURED 2026-10-21: /system_stats is the wrong liveness probe. Its handler
 * (ComfyUI server.py) calls comfy.model_management.get_free_memory(d) for the
 * CUDA device, so a DEAD GPU CONTEXT turns it into a 500 while ComfyUI itself
 * is still serving HTTP perfectly. The consequences were real:
 *
 *   - /api/health reported comfy:false on a healthy ComfyUI.
 *   - scripts/comfy-window-gate.ps1 read that as "ComfyUI is down" and tried to
 *     start a SECOND instance every minute on the same GPU.
 *   - The 11-scene storyboard render died with "CUDA error: unknown error" and
 *     the queue wedged with a job that never started.
 *
 * So:
 *   comfyAlive - ComfyUI's HTTP server is answering (/queue, pure HTTP, never
 *                touches the GPU). This is "is the service there".
 *   comfy      - the GPU context is usable (/system_stats succeeds). This is
 *                "can it actually do work", and it is what the studio's ComfyUI
 *                chip should show, because the chip tells the operator whether
 *                they can render RIGHT NOW.
 *
 * Keeping `comfy` as the GPU-usable signal is deliberate: reporting "ready"
 * while the GPU is dead would be a green light on a broken renderer.
 */
export async function GET() {
  const [ollama, comfyAlive, comfy] = await Promise.all([
    ping(`${CONFIG.ollamaUrl}/api/tags`),
    ping(`${CONFIG.comfyUrl}/queue`),
    ping(`${CONFIG.comfyUrl}/system_stats`),
  ]);
  return NextResponse.json(
    { ollama, comfy, comfyAlive },
    { headers: { 'Cache-Control': 'no-store, max-age=0' } },
  );
}
