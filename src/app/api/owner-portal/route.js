import {
  readPortal,
  generateBrief,
  generateDueBriefs,
  refreshAppHealth,
  recordEvent,
  setCounterValue,
  logBuilderSystem,
  builderSystemsCsv,
  addB2bInitiative,
  updateB2bInitiative,
  resolveManualAction,
} from '@/lib/ownerPortal';
import { apiOk, apiError, requireAuth } from '@/lib/apiUtils';
import { primeComplaints, resolveComplaint, flushComplaints } from '@/lib/complaintAlerts';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
// MEASURED 2026-10-16: this route can call an LLM. The `rd-implement` action runs
// implementFinding() end to end - patch generation, apply, syntax verify - which is
// routinely longer than a platform function default. Ten sibling slow routes
// already declare a maxDuration; this one did not, so the only thing standing
// between a legitimate 90-second implement and a platform kill at 60s was nothing.
// The Boss saw the result as "Unexpected token 'A'..." because the platform error
// page is not JSON.
export const maxDuration = 300;

export async function GET(request) {
  try {
    // Load durable state BEFORE reading. Without this, readPortal() falls back to
    // the ephemeral per-instance file, which on Vercel is empty - so the Boss
    // would see the outreach queue silently empty again on a cold instance.
    // Measured: this is the surface that reported ready=0 while 50 items sat in
    // Neon. Warming a nearby route first is not a fix, only luck.
    const [{ primeOutreach }, { primeOrg }] = await Promise.all([
      import('@/lib/outreach'),
      import('@/lib/orgHierarchy'),
    ]);
    const [{ primeInbox, readInbox }, { createSignedMediaUrl }] = await Promise.all([
      import('@/lib/bossInbox'),
      import('@/lib/mediaLinks'),
    ]);
    const { primeScout } = await import('@/lib/rdScout');
    await Promise.all([primeOutreach(), primeOrg(), primeInbox(), primeScout(), primeComplaints()]);
    // Produce due briefs cheaply on read if their time has passed and they don't exist yet.
    generateDueBriefs();
    const portal = readPortal();
    const inbox = readInbox();
    for (const draft of portal.marketingDrafts?.drafts || []) {
      const stored = inbox.find((item) => item.id === draft.id);
      for (const [urlKey, blobKey] of [['imageUrl', 'imageBlobUrl'], ['videoUrl', 'videoBlobUrl']]) {
        if (!stored?.[blobKey]) continue;
        const signed = await createSignedMediaUrl({
          pathname: stored[blobKey],
          origin: new URL(request.url).origin,
          route: '/api/public/upload-media',
          authPassword: process.env.AUTH_PASSWORD,
        });
        if (!signed.ok) throw new Error(signed.error);
        draft[urlKey] = signed.url;
      }
    }
    return apiOk(portal);
  } catch (error) {
    return apiError(String(error?.message || error), 500);
  }
}

export async function POST(request) {
  try {
    const body = await request.json().catch(() => ({}));
    const action = body.action || 'refresh';

    switch (action) {
      case 'refresh-health': {
        const health = await refreshAppHealth({ force: true });
        return apiOk({ health });
      }
      case 'generate-brief': {
        const kind = body.kind === 'evening' ? 'evening' : 'morning';
        const result = generateBrief(kind, { force: body.force === true });
        return apiOk(result);
      }
      case 'record-event': {
        const result = recordEvent(body.type, { delta: body.delta, note: body.note });
        if (!result.ok) return apiError(result.error);
        return apiOk({ ...result, counters: readPortal().counters });
      }
      case 'set-counter': {
        const result = setCounterValue(body.counter, body.value);
        if (!result.ok) return apiError(result.error);
        return apiOk({ ...result, counters: readPortal().counters });
      }
      case 'log-system': {
        const result = logBuilderSystem({ name: body.name, completePrice: body.completePrice, specs: body.specs, imageUrl: body.imageUrl });
        if (!result.ok) return apiError(result.error);
        return apiOk({ ...result, systemsBuilt: readPortal().counters.systemsBuilt });
      }
      case 'export-csv': {
        const result = builderSystemsCsv({ date: body.date || undefined });
        if (!result.ok) return apiError(result.error);
        return apiOk(result);
      }
      case 'b2b-add': {
        const result = addB2bInitiative({ title: body.title, note: body.note, status: body.status });
        if (!result.ok) return apiError(result.error);
        return apiOk({ ...result, initiatives: readPortal().b2bInitiatives });
      }
      case 'b2b-update': {
        const result = updateB2bInitiative(body.id, { status: body.status, note: body.note });
        if (!result.ok) return apiError(result.error);
        return apiOk({ ...result, initiatives: readPortal().b2bInitiatives });
      }
      case 'manual-action': {
        if (String(body.id || '').startsWith('complaint:')) {
          await primeComplaints();
          const result = resolveComplaint(body.id, body.resolution);
          if (!result.ok) return apiError(result.error);
          const saved = await flushComplaints();
          if (!saved.ok) return apiError(saved.error || 'Complaint resolution could not be saved.');
          const portal = readPortal();
          return apiOk({ ...result, manualActions: portal.manualActions, manualArchive: portal.manualArchive });
        }
        const result = resolveManualAction(body.id, { resolution: body.resolution, title: body.title, note: body.note });
        if (!result.ok) return apiError(result.error);
        const portal = readPortal();
        return apiOk({ ...result, manualActions: portal.manualActions, manualArchive: portal.manualArchive });
      }
      case 'insight-implement': {
        const { resolveInsight } = await import('@/lib/agentInsights');
        const result = await resolveInsight(body.id);
        const portal = readPortal();
        if (!result.ok) return apiError(result.error);
        return apiOk({ ...result, insights: portal.insights });
      }
      case 'insight-decline': {
        const { dismissInsight } = await import('@/lib/agentInsights');
        const result = dismissInsight(body.id);
        const portal = readPortal();
        return apiOk({ ...result, insights: portal.insights });
      }
      case 'rd-scan': {
        const { runRdScout } = await import('@/lib/rdScout');
        const result = await runRdScout();
        return apiOk({ ...result, rdScout: readPortal().rdScout });
      }
      case 'rd-ceo-review': {
        const { ceoReviewFindings, primeScout, flushScout } = await import('@/lib/rdScout');
        await primeScout();
        const result = await ceoReviewFindings({ limit: 1, findingIds: [String(body.id)] });
        const persisted = await flushScout();
        if (result.status === 'error' || persisted?.ok === false) return apiError(result.note || persisted.error);
        return apiOk({ ...result, rdScout: readPortal().rdScout });
      }
      case 'rd-implement': {
        const { implementFinding, primeScout, flushScout } = await import('@/lib/rdScout');
        await primeScout();
        const result = await implementFinding(body.id, { guidance: body.guidance });
        if (!result.ok) return apiError(result.error);
        const saved = await flushScout();
        if (saved?.ok === false) return apiError(saved.error);
        return apiOk({ ...result, rdScout: readPortal().rdScout });
      }
      case 'outreach-gate': {
        const { applyQualityGate, primeOutreach, flushOutreach } = await import('@/lib/outreach');
        await primeOutreach();
        const result = applyQualityGate();
        await flushOutreach();
        return apiOk({ ...result, outreach: readPortal().outreach });
      }
      case 'reddit-reply-posted': {
        const authError = await requireAuth(request);
        if (authError) return authError;
        const { primeOutreach, flushOutreach, markRedditReplyPosted } = await import('@/lib/outreach');
        await primeOutreach();
        const result = markRedditReplyPosted(body.id);
        if (!result.ok) return apiError(result.error, 404);
        const saved = await flushOutreach();
        if (!saved.ok) return apiError('The reply status could not be saved.', 503);
        return apiOk({ note: 'Reddit reply recorded as manually posted.' });
      }
      case 'outreach-send': {
        // primeOutreach loads the durable outbox from Neon; flushOutreach awaits
        // the write. Without prime, readOutbox() falls back to the ephemeral
        // per-instance file, which on Vercel is empty - that is why this button
        // reported attempted:0 while 50 items sat ready.
        const { sendApprovedItems, primeOutreach, flushOutreach } = await import('@/lib/outreach');
        await primeOutreach();
        const result = await sendApprovedItems({ ids: Array.isArray(body.ids) ? body.ids : [], channel: body.channel || null });
        const saved = await flushOutreach();
        if (!saved.ok) console.error(`[owner-portal] outreach write not durable: ${saved.error}`);
        return apiOk({ ...result, durable: saved.ok, outreach: readPortal().outreach, insights: readPortal().insights, manualActions: readPortal().manualActions });
      }
      case 'outreach-skip': {
        const { setOutreachItemSkipped } = await import('@/lib/outreach');
        const result = setOutreachItemSkipped(body.id, { skip: body.skip !== false, note: body.note });
        if (!result.ok) return apiError(result.error);
        return apiOk({ ...result, outreach: readPortal().outreach, manualActions: readPortal().manualActions });
      }
      case 'outreach-reprice': {
        const { repriceReadyMessages } = await import('@/lib/outreach');
        const result = await repriceReadyMessages({ force: body.force === true, limit: Number.isInteger(body.limit) ? body.limit : 20 });
        return apiOk({ ...result, outreach: readPortal().outreach });
      }
      default:
        return apiError(`Unknown action "${action}".`);
    }
  } catch (error) {
    return apiError(String(error?.message || error), 500);
  }
}
