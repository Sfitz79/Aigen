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
import { apiOk, apiError } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    // Produce due briefs cheaply on read if their time has passed and they don't exist yet.
    generateDueBriefs();
    return apiOk(readPortal());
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
        const result = resolveManualAction(body.id, { resolution: body.resolution, title: body.title, note: body.note });
        if (!result.ok) return apiError(result.error);
        const portal = readPortal();
        return apiOk({ ...result, manualActions: portal.manualActions, manualArchive: portal.manualArchive });
      }
      case 'rd-scan': {
        const { runRdScout } = await import('@/lib/rdScout');
        const result = await runRdScout();
        return apiOk({ ...result, rdScout: readPortal().rdScout });
      }
      case 'rd-implement': {
        const { implementFinding } = await import('@/lib/rdScout');
        const result = await implementFinding(body.id, { guidance: body.guidance });
        if (!result.ok) return apiError(result.error);
        return apiOk({ ...result, rdScout: readPortal().rdScout });
      }
      default:
        return apiError(`Unknown action "${action}".`);
    }
  } catch (error) {
    return apiError(String(error?.message || error), 500);
  }
}