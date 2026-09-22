import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';
import { loadWorkflow, injectWorkflow, queueWorkflow } from '@/lib/comfy';
import { composePcAdvertVisual, hardenBuildMockupPrompt } from '@/lib/advertVisual';
import { pcbPartRenderTraits } from '@/lib/pcbPartsIntelScout';

const NEGATIVES = {
  image: 'blurry, low quality, low resolution, distorted, deformed, bad anatomy, watermark, jpeg artifacts',
  video:
    'Overexposure, static, blurred details, subtitles, paintings, pictures, still, overall gray, worst quality, low quality, JPEG compression residue, ugly, mutilated, redundant fingers, poorly painted hands, poorly painted faces, deformed, disfigured, deformed limbs, fused fingers, cluttered background, three legs, a lot of people in the background, upside down',
  audio: '',
  poster: '',
  custom: 'blurry, low quality',
};

const PC_SIGNAL = /pc|gaming|build|rig|computer|desktop|case|gpu|graphics card|rtx|ryzen|nvidia|amd|intel/i;

function isSdxlCheckpoint(ckpt) {
  return /sdxl|realvis|juggernaut|xl/i.test(String(ckpt || ''));
}

export async function POST(request) {
  try {
    const { prompt, mode = 'image', clientId, ckpt, preset: rawPreset, steps, width, height, length, duration, workflow, inject, text, font_size, color, position, align, parts, traits } =
      await request.json();

    if (!prompt) return NextResponse.json({ error: 'Prompt is required.' }, { status: 400 });

    // When no preset is given, pick the workflow that matches the active
    // image checkpoint: SDXL photoreal checkpoints need the SD workflow
    // (28-step, cfg 7), otherwise fall back to the fast Flux workflow.
    const resolvedCkpt = ckpt || defaultCkpt(mode);
    const preset = mode === 'image' ? rawPreset || (isSdxlCheckpoint(resolvedCkpt) ? 'sd' : 'flux') : rawPreset;

    // Photo-realism mandate: harden still PC advert images so they never look
    // like a fictional/futuristic render.
    let activePrompt = prompt;
    let extraNegative = '';
    let realismFlags = null;
    const pcSignalText = String(prompt);
    if (mode === 'image' && PC_SIGNAL.test(pcSignalText)) {
      const visual = composePcAdvertVisual({ type: 'photo', customPrompt: pcSignalText });
      activePrompt = visual.prompt;
      extraNegative = visual.negative;
      realismFlags = { changed: visual.changed, hits: visual.hits };
    }

    // True-to-product build mockups: when the caller sends real part names, merge
    // the parts-intel render-traits registry and ban invented cases/fans/content.
    const isMockup = /mockup|pctgbuild|e-commerce product photograph/i.test(pcSignalText) || (parts && Object.keys(parts).length);
    if (mode === 'poster' && isMockup) {
      const registry = pcbPartRenderTraits();
      const hardened = hardenBuildMockupPrompt(pcSignalText, traits || registry, { parts });
      activePrompt = hardened.prompt;
      extraNegative = hardened.negative;
      realismFlags = { changed: hardened.changed, traits: hardened.traitsUsed };
    }

    let wf;
    if (mode === 'custom') {
      if (!workflow) {
        return NextResponse.json({ error: 'Paste a ComfyUI API-format workflow JSON first.' }, { status: 400 });
      }
      try {
        wf = typeof workflow === 'string' ? JSON.parse(workflow) : workflow;
      } catch {
        return NextResponse.json({ error: 'The pasted workflow is not valid JSON.' }, { status: 400 });
      }
      // Accept both a raw node graph and a full /prompt payload
      if (wf && wf.prompt && typeof wf.prompt === 'object' && !wf.class_type) wf = wf.prompt;
    } else {
      try {
        wf = loadWorkflow(mode, preset);
      } catch (e) {
        return NextResponse.json({ error: e.message }, { status: 400 });
      }
      if (wf && wf._note) return NextResponse.json({ error: wf._note }, { status: 400 });
    }

    const overrides = {
      prompt: activePrompt,
      negative: (preset === 'flux' ? '' : NEGATIVES[mode] ?? '') + (extraNegative ? `, ${extraNegative}` : ''),
      seed: Math.floor(Math.random() * 2 ** 31),
      ckpt: ckpt || defaultCkpt(mode),
      vae: CONFIG.videoVae,
    };
    if (mode === 'poster') {
      overrides.negative = '';
      overrides.text = text ?? prompt;
      overrides.font_size = font_size ?? 5;
      overrides.color = color ?? '#ffffff';
      overrides.position = position ?? 'bottom';
      overrides.align = align ?? 'center';
    }
    if (steps) overrides.steps = Number(steps);
    if (width && height) {
      overrides.width = Number(width);
      overrides.height = Number(height);
    }
    if (length) overrides.length = Math.max(8, Math.round(Number(length) * 16 / 8) * 8);
    if (duration) overrides.duration = Number(duration);
    if (mode === 'image' && preset === 'flux') {
      overrides.cfg = 1.0;
      overrides.steps = overrides.steps || 4;
    }
    if (mode === 'image' && preset === 'sd') {
      overrides.cfg = 7.0;
      overrides.steps = overrides.steps || 28;
    }
    if (mode === 'poster') {
      overrides.cfg = 1.0;
      overrides.steps = overrides.steps || 6;
    }
    if (mode === 'video') overrides.cfg = 5.0;
    if (inject === false) overrides.injectPrompt = false;

    injectWorkflow(wf, overrides);

    const data = await queueWorkflow(wf, clientId || 'aigen-' + Math.random().toString(36).slice(2, 10));

    if (data.error) {
      return NextResponse.json(
        { error: 'ComfyUI rejected the workflow: ' + JSON.stringify(data.error).slice(0, 600) },
        { status: 400 }
      );
    }

    return NextResponse.json({ prompt_id: data.prompt_id, ...(realismFlags ? { realism: realismFlags } : {}) });
  } catch (error) {
    return NextResponse.json(
      { error: `Cannot reach ComfyUI at ${CONFIG.comfyUrl}. Is it running? ${error.message}` },
      { status: 502 }
    );
  }
}

function defaultCkpt(mode) {
  if (mode === 'video') return CONFIG.videoCkpt;
  if (mode === 'audio') return CONFIG.audioCkpt;
  return CONFIG.imageCkpt;
}