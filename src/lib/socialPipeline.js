import { CONFIG } from './config.js';

/**
 * socialPipeline.js — Studio content-distribution pipeline.
 *
 * Every successful Studio publish (Facebook/Instagram/X/LinkedIn via the
 * built-in publisher) is fanned out through two independent paths:
 *
 *  PATH A — Direct (primary, no extra dependencies):
 *    1. Matomo   — track the publish as a custom event (always, cheap).
 *    2. Listmonk — drop a "new on pctechguyonline" newsletter campaign into
 *                  the queue (listmonkToken set).
 *    3. Mixpost  — schedule the same creatives on extra channels (only when
 *                  MIXPOST_API_TOKEN exists and its API is enabled).
 *
 *  PATH B — Activepieces webhook (optional richer orchestration): pushes a
 *           `studio/publish` event to ACTIVEPIECES_WEBHOOK_URL for flows built
 *           in the Activepieces editor.
 *
 * Every call is fire-and-forget so a slow/down service never blocks publishing.
 */

export function pipelineConfig() {
  return {
    webhookUrl: String(CONFIG.activepiecesWebhookUrl || '').trim(),
    apApiKey: String(CONFIG.activepiecesApiKey || '').trim(),
    listmonkUrl: String(CONFIG.listmonkUrl || 'http://127.0.0.1:9000').trim().replace(/\/+$/, ''),
    listmonkToken: String(CONFIG.listmonkApiToken || '').trim(),
    listmonkListId: String(CONFIG.listmonkListId || '').trim(),
    mixpostUrl: String(CONFIG.mixpostUrl || 'http://127.0.0.1:8082').trim().replace(/\/+$/, ''),
    mixpostToken: String(CONFIG.mixpostApiToken || '').trim(),
    matomoUrl: String(CONFIG.matomoUrl || 'http://127.0.0.1:8080').trim().replace(/\/+$/, ''),
    matomoToken: String(CONFIG.matomoApiToken || '').trim(),
    matomoSiteId: String(CONFIG.matomoSiteId || '').trim(),
  };
}

export function pipelineStatus() {
  const cfg = pipelineConfig();
  const enabled = !!(cfg.webhookUrl || cfg.matomoToken || cfg.listmonkToken || cfg.mixpostToken);
  return {
    enabled,
    activepiecesWebhook: cfg.webhookUrl || null,
    listmonk: cfg.listmonkToken ? `connected (${cfg.listmonkUrl}, list ${cfg.listmonkListId || '?'})` : 'needs LISTMONK_API_TOKEN',
    mixpost: cfg.mixpostToken ? `connected (${cfg.mixpostUrl}, ${Array.isArray(cfg.mixpostAccounts) && cfg.mixpostAccounts.length ? cfg.mixpostAccounts.length + ' account(s)' : '0 accounts - NOT publishing yet'})` : 'needs MIXPOST_API_TOKEN',
    matomo: cfg.matomoToken && cfg.matomoSiteId ? `connected (${cfg.matomoUrl}, site ${cfg.matomoSiteId})` : 'needs MATOMO_API_TOKEN + MATOMO_SITE_ID',
  };
}

/**
 * Mixpost post would-be platforms. A post only becomes a LIVE external publish
 * when at least one social account is connected AND the API accepts it with a
 * non-empty accounts list. Everything else is tracking/newsletter plumbing.
 * @returns {string[]}
 */
export function mixpostLivePlatforms() {
  const cfg = pipelineConfig();
  return (Array.isArray(cfg.mixpostAccounts) ? cfg.mixpostAccounts : []).filter(Boolean).map(String);
}

/**
 * Direct distribution: Matomo event + Listmonk campaign (+ Mixpost when
 * configured). Resolves to a summary; never throws.
 * @returns {Promise<{ok: boolean, steps: Array}>}
 */
export async function distributePost({ message = '', platforms = [], imageUrl = '', videoUrl = '', results = [], scheduleId = '' }) {
  const cfg = pipelineConfig();
  const steps = [];
  const label = String(message || '').slice(0, 160).trim() || 'Studio publish';
  const platformLabel = (Array.isArray(platforms) ? platforms : [platforms]).map((p) => (typeof p === 'string' ? p : p?.id || '')).filter(Boolean).join(',');

  // 1) Matomo custom event (always attempted; failing it is non-fatal).
  if (cfg.matomoToken && cfg.matomoSiteId) {
    try {
      const params = new URLSearchParams({
        idsite: cfg.matomoSiteId,
        rec: '1',
        action_name: label,
        e_c: 'Social',
        e_a: 'Publish',
        e_n: platformLabel || 'unknown',
        token_auth: cfg.matomoToken,
        url: imageUrl || videoUrl || (cfg.webhookUrl ? 'https://pctechguyonline.com' : 'aigen-studio'),
        _id: scheduleId || 'aigen',
        cdt: new Date().toISOString().replace('T', ' ').slice(0, 19),
      });
      const res = await fetch(`${cfg.matomoUrl}/matomo.php?${params}`, {
        method: 'POST',
        signal: AbortSignal.timeout(10000),
      });
      steps.push({ step: 'matomo', ok: res.ok, status: res.status });
      if (!res.ok) console.warn('[social-pipeline] matomo track failed', res.status);
    } catch (err) {
      steps.push({ step: 'matomo', ok: false, error: err?.message || String(err) });
    }
  } else {
    steps.push({ step: 'matomo', ok: false, skipped: 'MATOMO_API_TOKEN/SITE_ID not configured' });
  }

  // 2) Listmonk newsletter campaign (draft, queued for review/send).
  if (cfg.listmonkToken) {
    try {
      const title = label.replace(/\s+/g, ' ').slice(0, 98);
      const bodyLines = [
        '---',
        '',
        typeof message === 'string' ? message.trim().slice(0, 1000) : '',
        '',
        imageUrl ? `![Post visual](${imageUrl})` : '',
        '',
        'Posted to: ' + (platformLabel || 'pctechguyonline channels'),
        '',
        '— PCTechGuy Online',
        '',
      ].filter((l) => l !== null);
      const payload = {
        name: `Studio publish ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`,
        subject: `New from PCTechGuy Online: ${title}`,
        lists: [Number(cfg.listmonkListId) || 1],
        from_email: 'info@pctechguyonline.com',
        content_type: 'markdown',
        type: 'regular',
        status: 'draft',
        body: bodyLines.join('\n'),
      };
      const res = await fetch(`${cfg.listmonkUrl}/api/campaigns`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `token ${cfg.listmonkToken}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        steps.push({ step: 'listmonk', ok: true, status: res.status, campaignId: data?.data?.id || null });
      } else {
        steps.push({ step: 'listmonk', ok: false, status: res.status, error: data?.error || `HTTP ${res.status}` });
        console.warn('[social-pipeline] listmonk campaign failed', res.status, data?.error);
      }
    } catch (err) {
      steps.push({ step: 'listmonk', ok: false, error: err?.message || String(err) });
    }
  } else {
    steps.push({ step: 'listmonk', ok: false, skipped: 'LISTMONK_API_TOKEN not configured' });
  }

  // 3) Mixpost — THE ONLY step that actually reaches Facebook/Instagram/X/LinkedIn.
  //    It refuses to claim a "published" post unless at least one connected
  //    social account exists. Real Mixpost API (docs.mixpost.app/api): the URL
  //    is <core_path>/api/<workspaceUuid>/... and the payload is versions[]-based
  //    and takes integer account IDs, so we resolve the core path + workspace
  //    UUID first (both core-path styles are tried — the docker image may serve
  //    the panel at the root instead of /mixpost).
  if (cfg.mixpostToken) {
    const session = await mixpostSession();
    if (!session) {
      steps.push({ step: 'mixpost', ok: false, error: 'MIXPOST_URL/MIXPOST_API_TOKEN not configured or API unreachable' });
    } else if (session.error) {
      steps.push({ step: 'mixpost', ok: false, error: session.error });
      console.warn('[social-pipeline] mixpost unavailable:', session.error);
    } else if (!session.accountIds.length) {
      steps.push({ step: 'mixpost', ok: false, skipped: 'No connected social accounts in Mixpost (connect FB/IG/X in http://localhost:8082 Accounts) — NOT published to any platform.' });
      console.warn('[social-pipeline] mixpost publish BLOCKED — no connected accounts, refusing to claim a fake publish');
    } else {
      try {
        const res = await fetch(`${session.base}/${session.workspaceUuid}/posts`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${cfg.mixpostToken}`,
          },
          body: JSON.stringify({
            schedule_now: true,
            accounts: session.accountIds,
            versions: [
              {
                account_id: 0,
                is_original: true,
                content: [{ body: String(message || '').slice(0, 500), media: [] }],
                options: {},
              },
            ],
          }),
          signal: AbortSignal.timeout(10000),
        });
        const ok = res.ok;
        steps.push({ step: 'mixpost', ok, status: res.status, publishedTo: session.platformLabels.join(',') });
        if (!ok) {
          const data = await res.json().catch(() => ({}));
          console.warn('[social-pipeline] mixpost publish failed', res.status, data?.message || data?.error || '');
        }
      } catch (err) {
        steps.push({ step: 'mixpost', ok: false, error: err?.message || String(err) });
      }
    }
  } else {
    steps.push({ step: 'mixpost', ok: false, skipped: 'MIXPOST_API_TOKEN not configured — NOT published to Facebook/Instagram/X.' });
  }

  // Truth gate: a publish is only `ok` when a REAL platform accepted the post
  // (Mixpost with a connected account). Matomo tracking + Listmonk draft are
  // telemetry/newsletter plumbing, NOT platform publishes — so they never
  // upgrade a skipped Mixpost into a claimed "posted to Facebook/Instagram".
  const realPublish = steps.find((s) => s.step === 'mixpost' && s.ok);
  return { ok: !!realPublish?.publishedTo, steps, publishedTo: realPublish?.publishedTo || '' };
}

/**
 * Resolve the Mixpost API base, workspace UUID and connected accounts in one pass.
 * Real Mixpost API (docs.mixpost.app/api):
 *   GET <core_path>/api/workspaces -> {data:[{id,uuid,name,...}]}  (pick first UUID)
 *   GET <core_path>/api/{workspaceUuid}/accounts -> {data:[{id,name,provider,authorized}]}
 * Both core-path styles (with and without the default `mixpost` segment) are tried
 * because the docker image may serve the panel at the root.
 * @returns {Promise<null | {error?: string, base?: string, workspaceUuid?: string, accountIds?: number[], platformLabels?: string[]}>}
 */
async function mixpostSession() {
  const cfg = pipelineConfig();
  if (!cfg.mixpostToken) return null;
  const bases = [`${cfg.mixpostUrl}/mixpost/api`, `${cfg.mixpostUrl}/api`];
  const common = { headers: { Accept: 'application/json', Authorization: `Bearer ${cfg.mixpostToken}` } };
  for (const base of bases) {
    try {
      const wsRes = await fetch(`${base}/workspaces`, { ...common, signal: AbortSignal.timeout(8000) });
      if (wsRes.status === 404) continue;
      if (!wsRes.ok) return { error: `workspaces HTTP ${wsRes.status} (token rejected?)` };
      const wsData = await wsRes.json().catch(() => ({}));
      const ws = Array.isArray(wsData?.data) ? wsData.data[0] : null;
      if (!ws?.uuid) return { error: 'no workspace UUID returned — create an Access Token with workspace access first' };
      const accRes = await fetch(`${base}/${ws.uuid}/accounts`, { ...common, signal: AbortSignal.timeout(8000) });
      if (!accRes.ok) return { error: `accounts HTTP ${accRes.status}` };
      const accData = await accRes.json().catch(() => ({}));
      const accounts = Array.isArray(accData?.data) ? accData.data : [];
      return {
        base,
        workspaceUuid: ws.uuid,
        accountIds: accounts.map((a) => Number(a?.id)).filter((n) => Number.isInteger(n) && n > 0),
        platformLabels: accounts.filter((a) => a?.id).map((a) => String(a?.provider || a?.platform || '')).filter(Boolean),
      };
    } catch (err) {
      return { error: err?.message || String(err) };
    }
  }
  return { error: 'no matching API path found (checked /mixpost/api and /api)' };
}

/**
 * Push a publish event to the Activepieces webhook (fire-and-forget).
 * @returns {Promise<{ok: boolean, status?: number, skipped?: string}>}
 */
export async function pushPublishEvent({ message = '', platforms = [], imageUrl = '', videoUrl = '', results = [], scheduleId = '' }) {
  const cfg = pipelineConfig();
  if (!cfg.webhookUrl) return { ok: false, skipped: 'ACTIVEPIECES_WEBHOOK_URL not configured' };
  const headers = { 'Content-Type': 'application/json' };
  if (cfg.apApiKey) headers['Authorization'] = `Bearer ${cfg.apApiKey}`;
  const payload = {
    event: 'studio/publish',
    at: new Date().toISOString(),
    scheduleId: String(scheduleId || ''),
    message: String(message || '').slice(0, 500).trim(),
    platforms: Array.isArray(platforms) ? platforms : [String(platforms)],
    imageUrl: String(imageUrl || ''),
    videoUrl: String(videoUrl || ''),
    results: Array.isArray(results)
      ? results.map((r) => ({ platform: r?.platform || '', ok: !!r?.ok, id: r?.id || '', error: r?.error || '' }))
      : [],
  };
  try {
    const res = await fetch(cfg.webhookUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`Activepieces webhook HTTP ${res.status}`);
    return { ok: true, status: res.status };
  } catch (err) {
    console.warn('[social-pipeline] webhook push failed (non-blocking):', err?.message);
    return { ok: false, error: err?.message || String(err) };
  }
}