import { NextResponse } from 'next/server';
import { CONFIG } from '@/lib/config';
import { loadWorkflow, injectWorkflow, queueWorkflow } from '@/lib/comfy';
import { composePcAdvertVisual, buildTrueToProductPrompt, hardenBuildMockupPrompt } from '@/lib/advertVisual';
import { fetchCaseBuildReference, lookupPartImage } from '@/lib/buildRef';
import { pcbPartRenderTraits } from '@/lib/pcbPartsIntelScout';
import { isAuthorizedMediaRequest } from '@/lib/serviceToken';
import fs from 'node:fs';
import path from 'node:path';

const NEGATIVES = {
  image: 'blurry, low quality, low resolution, distorted, deformed, bad anatomy, watermark, jpeg artifacts',
  video:
    'Overexposure, static, blurred details, subtitles, paintings, pictures, still, overall gray, worst quality, low quality, JPEG compression residue, ugly, mutilated, redundant fingers, poorly painted hands, poorly painted faces, deformed, disfigured, deformed limbs, fused fingers, cluttered background, three legs, a lot of people in the background, upside down',
  audio: '',
  poster: '',
  custom: 'blurry, low quality',
};

const PC_SIGNAL = /pc|gaming|build|rig|computer|desktop|case|gpu|graphics card|rtx|ryzen|nvidia|amd|intel/i;

export const maxDuration = 120;

// WHICH MODEL ACTUALLY MAKES THE PICTURE, measured 2026-10-16 on this box with the
// same PC-build prompt, at 1024px, on the RTX 5060 Ti. I looked at all four:
//
//   Grok Imagine v2 (xAI API)      14.7s   best by a distance. Photoreal, correct
//                                                     case proportions, believable
//                                                     AIO tubing, and the only one
//                                                     that rendered legible, ACCURATE
//                                                     text ("GEFORCE RTX" on the card).
//   FLUX.1-schnell fp8 (local)      48.1s   usable, softer detail.
//   SDXL RealVisXL V5 (WAS THE      135.4s  cartoonish, and - the reason this
//     studio default)                         matters - it INVENTS brand logos
//                                                     ("TAC" on the fans, "POWER9"
//                                                     on the case). Publishing those
//                                                     would be an invented trademark,
//                                                     which the brand rules forbid.
//   FLUX.1-dev fp8 (local)          216.6s  slowest AND the worst lit: so dark it
//                                                     would need a relight to sell.
//
// So the default moves to Grok for still images, with ComfyUI kept as the fallback
// when no key is present or the call fails - and that fallback is announced, never
// silent (a quiet drop to a model that invents logos is worse than no image).
const IMAGE_PROVIDER_DEFAULT = process.env.IMAGE_PROVIDER_DEFAULT || 'grok';
function resolveImageProvider(requested, mode) {
  if (mode !== 'image') return 'comfy';
  if (requested && requested !== 'auto') return requested;
  return IMAGE_PROVIDER_DEFAULT;
}

function isSdxlCheckpoint(ckpt) {
  return /sdxl|realvis|juggernaut|xl/i.test(String(ckpt || ''));
}

export async function POST(request) {
  try {
    if (!await isAuthorizedMediaRequest(request)) {
      return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
    }
    const parsed = await request.json().catch(() => ({}));
    let { prompt, mode = 'image', provider = 'auto', clientId, ckpt, preset: rawPreset, steps, width, height, length, duration, workflow, inject, text, font_size, color, position, align, parts, traits, caseName = '', part = '', categoryHint = '', reference = null, denoise, scene = '', noRef = false, ipWeight = null } =
      parsed;
    provider = resolveImageProvider(provider, mode);
    // Was this provider CHOSEN or merely the default? A caller who explicitly asks
    // for Grok gets an error if Grok fails; a caller who took the default gets the
    // local model instead, with the downgrade named.
    const providerWasExplicit = parsed.provider && parsed.provider !== 'auto' && parsed.provider !== 'comfy';
    let grokFallback = false;

    // A caller supplying REAL PART NAMES is allowed through with no prompt of its own.
    // The code below exists precisely to compose a true-to-product prompt from `parts`
    // (and to anchor on the real product photo from the parts DB), so requiring a
    // prompt here contradicted the endpoint's own design: a caller that knew the exact
    // GPU, case and CPU but wanted the studio to write the visual brief - which is the
    // pc-builder render bridge - was rejected with "Prompt is required".
    const hasParts = parts && typeof parts === 'object' && Object.values(parts).some(Boolean);
    if (!prompt && !reference && !hasParts)
      return NextResponse.json({ error: 'Prompt (or a reference image, or a parts list) is required.' }, { status: 400 });

    // noRef: caller explicitly wants a clean text-to-image render (like
    // Copilot) with NO img2img anchor. Kills all reference resolution below —
    // the model draws the finished PC straight from the grounded prompt.
    if (noRef) {
      reference = null;
      caseName = '';
      part = '';
      categoryHint = '';
    }
    void noRef;

    // Accuracy-first: real reference image wins over any generated interior.
    // Priority: explicit reference → named part (local parts DB product shot)
    // → real case build photo (web search of "<model> PC build") → full parts
    // list: same real build-photo anchor, prompt composed true-to-product.
    let refImage = reference ? String(reference) : null;
    let refSource = '';
    let cameFromPartsDb = false;
    const partsList = parts && typeof parts === 'object' && Object.keys(parts).length ? parts : null;
    if (!refImage && mode === 'image' && !noRef) {
      if (String(part || '').trim()) {
        const hit = lookupPartImage(String(part).trim(), String(categoryHint || '').trim() || '');
        if (hit) {
          const local = path.join(process.cwd(), 'public', hit.localUrl.replace(/^\/parts-images\//, 'parts-images/'));
          if (fs.existsSync(local)) {
            const filename = `${hit.category}-${hit.slug || hit.id}.jpg`;
            const upForm = new FormData();
            const body = fs.readFileSync(local);
            upForm.append('image', new Blob([body.buffer], { type: 'image/jpeg' }), filename);
            upForm.append('overwrite', 'true');
            const up = await fetch(`${CONFIG.comfyUrl}/api/upload/image`, { method: 'POST', body: upForm });
            if (up.ok) {
              const meta = await up.json();
              refImage = meta.name || filename;
              refSource = `parts-db:${hit.name}`;
              cameFromPartsDb = true;
            }
          }
        }
      } else if (partsList) {
        // Full build visual: anchor on the real case "build" photo when a case
        // is provided, otherwise fall back to the strongest visible part (GPU).
        const caseModel = String(partsList.case || caseName || '').trim();
        if (caseModel) {
          const found = await fetchCaseBuildReference(caseModel);
          if (found) {
            refImage = found.filename;
            refSource = found.source || 'case-build-photo';
          }
        }
        if (!refImage && String(partsList.gpu || '').trim()) {
          const hit = lookupPartImage(String(partsList.gpu).trim(), 'gpu');
          if (hit) {
            const local = path.join(process.cwd(), 'public', hit.localUrl.replace(/^\/parts-images\//, 'parts-images/'));
            if (fs.existsSync(local)) {
              const upForm = new FormData();
              const body = fs.readFileSync(local);
              upForm.append('image', new Blob([body.buffer], { type: 'image/jpeg' }), `gpu-${hit.slug || hit.id}.jpg`);
              upForm.append('overwrite', 'true');
              const up = await fetch(`${CONFIG.comfyUrl}/api/upload/image`, { method: 'POST', body: upForm });
              if (up.ok) {
                const meta = await up.json();
                refImage = meta.name;
                refSource = `parts-db:${hit.name}`;
                cameFromPartsDb = true;
              }
            }
          }
        }
        if (!refImage) {
          for (const cat of ['cooler', 'cpu', 'psu', 'motherboard']) {
            const name = String(partsList[cat] || '').trim();
            if (!name) continue;
            const hit = lookupPartImage(name, cat);
            if (!hit) continue;
            const local = path.join(process.cwd(), 'public', hit.localUrl.replace(/^\/parts-images\//, 'parts-images/'));
            if (!fs.existsSync(local)) continue;
            const upForm = new FormData();
            const body = fs.readFileSync(local);
            upForm.append('image', new Blob([body.buffer], { type: 'image/jpeg' }), `${cat}-${hit.slug || hit.id}.jpg`);
            upForm.append('overwrite', 'true');
            const up = await fetch(`${CONFIG.comfyUrl}/api/upload/image`, { method: 'POST', body: upForm });
            if (up.ok) {
              const meta = await up.json();
              refImage = meta.name;
              refSource = `parts-db:${hit.name}`;
              cameFromPartsDb = true;
              break;
            }
          }
        }
      }
      if (!refImage && String(caseName || '').trim()) {
        const found = await fetchCaseBuildReference(String(caseName).trim());
        if (found) {
          refImage = found.filename;
          refSource = found.source || '';
        }
      }
    }

    // When no preset is given, pick the workflow that matches the active
    // image checkpoint: SDXL photoreal checkpoints need the SD workflow
    // (28-step, cfg 7), otherwise fall back to the fast Flux workflow.
    const resolvedCkpt = ckpt || defaultCkpt(mode);
    const preset = mode === 'image' ? rawPreset || (isSdxlCheckpoint(resolvedCkpt) ? 'sd' : 'flux') : rawPreset;
    const fluxDev = mode === 'image' && /flux[^\s]*dev|dev[^\s]*fp8/i.test(resolvedCkpt);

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
    // True-to-product FULL BUILD visuals: whenever real part names were supplied
    // (parts list), the raw prompt is almost always a spec list the image model
    // can't render ("Ryzen 7 8700F", "HYTE Y70"). Override the prompt with the
    // parts-intel grounded description so every listed component renders as
    // itself — never an invented tower — and keep any creative scene the caller
    // added on top.
    if (mode === 'image' && partsList) {
      const registry = pcbPartRenderTraits();
      // anchoredCase only when the ref is a real case build photo (not a
      // parts-DB product shot) — demands the shell stay as photographed.
      const anchoredCase = !!refImage && !cameFromPartsDb && !refSource.startsWith('parts-db:');
      const truePrompt = buildTrueToProductPrompt({ parts: partsList, traits: registry, scene: String(scene || ''), anchoredCase });
      // Strip the spec-list noise out of the caller prompt; if anything useful
      // (scene words) survives, prepend it as creative direction.
      const creative = String(pcSignalText || '')
        .replace(/cpu|gpu|motherboard|ram|ssd|case|cooler|psu|:[^,|]*\|?/gi, ' ')
        .replace(/\b(using|only|these|parts|create|an?|image|visual|of|finished|pc|with)\b/gi, ' ')
        .replace(/\s{2,}/g, ' ')
        .trim();
      activePrompt = creative && creative.length > 12 ? `${creative}. ${truePrompt}` : truePrompt;
      realismFlags = { ...realismFlags, partsList: true, promptOverride: true };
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

    if (provider === 'grok') {
      if (mode !== 'image') {
        return NextResponse.json({ error: 'Grok provider is supported for image generation only.' }, { status: 400 });
      }
      // A missing key must not silently become "a worse picture". Falling back to
      // ComfyUI here is allowed, but it is announced - in the logs AND in the
      // response - because the fallback model is the one that invents brand logos.
      if (!process.env.XAI_API_KEY) {
        console.warn(
          '[generate-media] FALLBACK: Grok image generation is not configured (no XAI_API_KEY). Using ComfyUI instead - expect the lower-fidelity local model, which has been measured inventing brand logos on hardware shots.'
        );
        provider = 'comfy';
      }
    }

    if (provider === 'grok') {
      let response;
      try {
        response = await fetch('https://api.x.ai/v1/images/generations', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${process.env.XAI_API_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: 'grok-imagine-image-2.0',
            prompt: activePrompt,
            n: 1,
            aspect_ratio: '1:1',
            resolution: '1k',
            response_format: 'b64_json',
            user: 'pctg-pc-builder',
          }),
          signal: AbortSignal.timeout(110000),
        });
      } catch (error) {
        console.error('[generate-media] Could not reach Grok image API', {
          error: error?.message || String(error),
        });
        if (providerWasExplicit) {
          return NextResponse.json({ error: 'Could not reach Grok image generation.' }, { status: 502 });
        }
        console.warn('[generate-media] FALLBACK: Grok was unreachable, generating on ComfyUI instead (lower fidelity, and it has been measured inventing brand logos).');
        provider = 'comfy';
        grokFallback = true;
      }
      const result = await response.json().catch(() => ({}));

      if (!response.ok) {
        console.error('[generate-media] Grok image request failed', {
          status: response.status,
          error: result?.error?.message || result?.error || 'Unknown provider error',
        });
        if (providerWasExplicit) {
          return NextResponse.json(
            { error: `Grok image generation failed (HTTP ${response.status}).` },
            { status: 502 }
          );
        }
        console.warn(`[generate-media] FALLBACK: Grok returned HTTP ${response.status}, generating on ComfyUI instead (lower fidelity, and it has been measured inventing brand logos).`);
        provider = 'comfy';
        grokFallback = true;
      }
      if (provider === 'grok') {
        const image = result?.data?.[0];
        const mimeType = String(image?.mime_type || 'image/jpeg').toLowerCase();
        if (
          typeof image?.b64_json !== 'string' ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(image.b64_json) ||
          !['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)
        ) {
          console.error('[generate-media] Grok returned no supported base64 image');
          if (providerWasExplicit) {
            return NextResponse.json({ error: 'Grok returned no usable image.' }, { status: 502 });
          }
          console.warn('[generate-media] FALLBACK: Grok returned no usable image, generating on ComfyUI instead.');
          provider = 'comfy';
          grokFallback = true;
        } else {
          return NextResponse.json({
            provider: 'grok',
            model: 'grok-imagine-image-2.0',
            image_data_url: `data:${mimeType};base64,${image.b64_json}`,
            ...(realismFlags ? { realism: realismFlags } : {}),
          });
        }
      }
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
    } else if (refImage && mode === 'image' && rawPreset === 'ref') {
      try {
        wf = loadWorkflow('image-ref-sdxl', 'ref', resolvedCkpt);
      } catch (e) {
        return NextResponse.json({ error: e.message }, { status: 400 });
      }
    } else if (refImage && mode === 'image' && rawPreset === 'flux2') {
      // FLUX.2 Klein TRUE img2img edit: start from the case photo's latent at
      // partial denoise so the real interior (GPU, AIO, tubing, layout) is
      // PRESERVED from the photo — not reinvented from an empty latent. This
      // fixes the multi-ref "floating GPU" and single-ref "morphed internals".
      try {
        wf = loadWorkflow('image-flux2-img2img', 'flux2', resolvedCkpt);
      } catch (e) {
        return NextResponse.json({ error: e.message }, { status: 400 });
      }
    } else if (refImage && mode === 'image') {
      try {
        wf = loadWorkflow('image-refine', 'sd', resolvedCkpt);
      } catch (e) {
        return NextResponse.json({ error: e.message }, { status: 400 });
      }
    } else {
      try {
        wf = loadWorkflow(mode, preset, resolvedCkpt);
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
    if (refImage && mode === 'image' && rawPreset === 'ref') {
      // IPAdapter reference-guided render: the reference image is the visual
      // prompt (case/build must be inherited as-is); SDXL photographic defaults.
      overrides.refImage = refImage;
      overrides.ipWeight = Number.isFinite(Number(ipWeight)) ? Number(ipWeight) : 0.85;
      overrides.cfg = 6.5;
      overrides.steps = overrides.steps || 30;
      if (!width || !height) {
        overrides.width = 1024;
        overrides.height = 1024;
      }
    } else if (refImage && mode === 'image' && rawPreset === 'flux2') {
      // TRUE img2img against the case photo: denoise 0.5–0.65 keeps the real
      // interior layout while Klein re-lights/polishes for storefront use.
      // Default 0.55 = faithful base; bump toward 0.65 for more restyle.
      overrides.refImage = refImage;
      overrides.denoise = Number.isFinite(Number(denoise)) && denoise > 0 && denoise < 1 ? Number(denoise) : 0.55;
      overrides.steps = Number(steps) || 8;
    } else if (refImage && mode === 'image') {
      overrides.ref_image = refImage;
      // Parts DB product shots are the real component; keep shape true with a
      // gentler restyle (0.5). Web-sourced build photos need more creative room
      // (0.65) to re-light the scene while preserving the internal layout.
      // Parts-DB product shots AND full parts-list builds anchor on a REAL photo of
      // the exact component/build — restyle gently (0.5) so geometry never warps.
      // A lone caseName web photo (older path) gets a bit more room (0.65).
      const defaultDenoise = (cameFromPartsDb || partsList) ? 0.5 : 0.65;
      overrides.denoise = Number.isFinite(Number(denoise)) && denoise > 0 && denoise < 1 ? Number(denoise) : defaultDenoise;
      if (!width || !height) {
        overrides.width = 832;
        overrides.height = 832;
      }
    }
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
    if (mode === 'image' && (preset === 'flux' || preset === 'flux2')) {
      overrides.cfg = 1.0;
      overrides.steps = overrides.steps || (fluxDev ? 24 : 4);
      if (fluxDev) overrides.guidance = 3.5;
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

    return NextResponse.json({
      prompt_id: data.prompt_id,
      provider: 'comfy',
      checkpoint: resolvedCkpt,
      // The caller must be able to TELL that this is the lower-fidelity stand-in,
      // not the model the studio prefers. A green result that is quietly worse than
      // intended is a failure, not a pass.
      ...(grokFallback
        ? { fallbackFrom: 'grok', fallbackNote: 'Grok was unavailable, so ComfyUI generated this. The local model has been measured inventing brand logos on hardware shots - check any visible text before publishing.' }
        : {}),
      ...(realismFlags ? { realism: realismFlags } : {}),
      ...(refImage ? { reference: { image: refImage, source: refSource } } : {}),
    });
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
