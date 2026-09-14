import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';
import { KOKORO_VOICES, kokoroReady } from '@/lib/tts';

export const dynamic = 'force-dynamic';

async function comfyModelLists() {
  try {
    const oi = await fetch(`${CONFIG.comfyUrl}/object_info`, { signal: AbortSignal.timeout(20000) }).then((r) => r.json());
    const grab = (node, key) => oi?.[node]?.input?.required?.[key]?.[0] || [];
    return {
      checkpoints: grab('CheckpointLoaderSimple', 'ckpt_name'),
      diffusion: grab('UNETLoader', 'unet_name'),
      vae: grab('VAELoader', 'vae_name'),
      clip: grab('CLIPLoader', 'clip_name'),
      controlnet: grab('ControlNetLoader', 'control_net_name'),
      lora: grab('LoraLoader', 'lora_name'),
    };
  } catch {
    return {};
  }
}

export async function GET() {
  const [tagsRes, ollamaModels] = await Promise.allSettled([
    fetch(`${CONFIG.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(10000) }),
    Promise.resolve(null),
  ]);
  let ollama = [];
  if (tagsRes.status === 'fulfilled' && tagsRes.value.ok) {
    const d = await tagsRes.value.json();
    ollama = (d.models || []).map((m) => ({ name: m.name, size: m.size, modified: m.modified_at }));
  }

  return NextResponse.json({
    ollama,
    comfy: await comfyModelLists(),
    voices: kokoroReady() ? KOKORO_VOICES : [],
    photoroom: !!CONFIG.photoroomApiKey,
    cloud: !!CONFIG.cloudApiKey,
  });
}
