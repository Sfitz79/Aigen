import { NextResponse } from 'next/server';
import { requireAuth, apiError } from '@/lib/apiUtils';
import { aiCeoStatus, runAiCeoDecision, validateDecision, loadAiCeoConfig, saveAiCeoConfig } from '@/lib/aiCeoPipeline';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 300;

/** Safe status: no credentials, no prompt text, just the wiring and last run. */
export async function GET(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  return NextResponse.json({ ok: true, ...(await aiCeoStatus()) });
}

/**
 * Run the strict pipeline. `{ feed, context?, task_type?, generate_visual?, model? }`.
 * `{ dryRun: true, decision, feed? }` validates a supplied decision offline -
 * no Ollama call, no ComfyUI queue - so the schema gate can be tested safely.
 */
export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  try {
    const body = await request.json().catch(() => ({}));
    if (body.dryRun === true) {
      const cfg = await loadAiCeoConfig();
      const validation = validateDecision(body.decision, {
        config: cfg,
        feed: body.feed || '',
        generateVisual: body.generate_visual !== false,
      });
      return NextResponse.json({
        ok: validation.ok,
        dryRun: true,
        decision: validation.decision,
        validation: { errors: validation.errors, corrections: validation.corrections },
        visual: { triggered: false, reason: 'dry run: ComfyUI is never queued' },
        note: 'Offline schema gate only. No model call and no GPU work.',
      }, { status: validation.ok ? 200 : 422 });
    }
    const result = await runAiCeoDecision({
      feed: body.feed || body.input || body.prompt,
      context: body.context || '',
      taskType: body.task_type || null,
      generateVisual: body.generate_visual !== false,
      model: body.model || null,
      timeoutMs: Number(body.timeout_ms) || 300000,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (error) {
    return apiError(error?.message || error, 500);
  }
}

/** Patch business_profile / ollama_runtime_rules / system_prompt without a deploy. */
export async function PUT(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  try {
    const body = await request.json().catch(() => ({}));
    const allowed = ['business_profile', 'ollama_runtime_rules', 'system_prompt', 'output_schema'];
    const patch = {};
    for (const key of allowed) if (key in body) patch[key] = body[key];
    if (!Object.keys(patch).length) return apiError('No editable config keys supplied.', 400);
    const saved = await saveAiCeoConfig(patch);
    return NextResponse.json({
      ok: true,
      savedKeys: Object.keys(patch),
      schema_version: saved.config.schema_version,
      note: 'Config stored in durable state. A future load merges it over the shipped defaults.',
    });
  } catch (error) {
    return apiError(error?.message || error, 500);
  }
}
