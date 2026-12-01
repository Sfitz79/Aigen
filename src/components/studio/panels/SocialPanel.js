'use client';

import { useState, useEffect, useCallback, useMemo, useRef, memo } from 'react';
import { enabledOnly, publishEnabledOnly, publishingDisabledPlatforms } from '@/lib/platformAvailability';
import {
  Loader2, ExternalLink, Share2, RefreshCw, Sparkles, Pencil, Trash2,
  Send, FileSpreadsheet, Search, Mail, Users,
} from 'lucide-react';
import { PanelLabel, CopyBtn } from '../StudioUi.js';
import SafeMedia from '../SafeMedia.js';
import FacebookSdkConnect from '../FacebookSdkConnect.js';
import { useStudio } from '../StudioContext.js';
import {
  initialTikTokForm, privacyOptions, privacyLabel, resolvePrivacy, declarationFor,
  commercialLabel, validateTikTokForm, buildTikTokPayload, interactionOptions,
  COMMERCIAL_HOVER_HINT, BRANDED_PRIVATE_HINT, PROCESSING_NOTICE,
} from '@/lib/tiktokPublishRules';

const SOCIAL_PLATFORMS = [
  { id: 'facebook-page', label: 'Facebook Page' },
  { id: 'facebook-group', label: 'Facebook Group', needsGroup: true },
  { id: 'instagram', label: 'Instagram' },
  { id: 'threads', label: 'Threads' },
  { id: 'x', label: 'X / Twitter' },
  { id: 'linkedin', label: 'LinkedIn' },
];

const CONNECT_CARDS = [
  { key: 'facebook', label: 'Facebook', authProvider: 'facebook' },
  { key: 'instagram', label: 'Instagram', authProvider: 'facebook' },
  { key: 'messenger', label: 'Messenger', authProvider: 'facebook' },
  { key: 'whatsapp', label: 'WhatsApp', authProvider: 'whatsapp', manual: true },
  { key: 'x', label: 'X / Twitter', authProvider: 'x' },
  { key: 'tiktok', label: 'TikTok', authProvider: 'tiktok' },
  { key: 'threads', label: 'Threads', authProvider: 'threads' },
  // Reddit is retired (Boss 2026-10-27, monitored manually) - it STAYS in this
  // array only so a future re-enable needs no edit elsewhere; enabledOnly()
  // below hides the card while it is in DEFAULT_DISABLED.
  { key: 'reddit', label: 'Reddit', authProvider: 'reddit' },
  { key: 'linkedin', label: 'LinkedIn', authProvider: 'linkedin' },
];

function toLocalDatetime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function SocialPanel() {
  const { socialPrefill: prefill, copiedId, copyText, settingsVersion: refreshKey } = useStudio();
  const [status, setStatus] = useState(null);
  const [postText, setPostText] = useState('');
  const [catalogueProduct,setCatalogueProduct]=useState(null);
  const [productTagMode,setProductTagMode]=useState('auto');
  const [imageUrl, setImageUrl] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [groupId, setGroupId] = useState('');
  const [platforms, setPlatforms] = useState(['facebook-page']);
  const [digest, setDigest] = useState(null);
  const [digestBusy, setDigestBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [results, setResults] = useState([]);
  // BOSS OVERRIDE of the quality gate (CEO decision, 2026-10-05). The Boss is the
  // final authority on a post he wrote himself, so this lets a manual post publish
  // even when the integrity test scores it down. It resets to OFF after a successful
  // publish so it cannot stay ticked and silently wave through later posts - the
  // whole point of a gate is that it has to be asked for each time.
  const [bossOverride, setBossOverride] = useState(false);
  const [bossOverrideReason, setBossOverrideReason] = useState('');
  // Separate override state for the TikTok box. TikTok has its own publish path and
  // consent gate, so the general composer's override cannot cover it.
  const [ttBossOverride, setTtBossOverride] = useState(false);
  const [ttBossOverrideReason, setTtBossOverrideReason] = useState('');

  // TikTok's Content Sharing Guidelines require the publish screen to be built
  // from LIVE creator info, so this boots with no privacy default, no checked
  // interactions and the commercial disclosure OFF. All the decisions live in
  // @/lib/tiktokPublishRules so scripts/verify-tiktok-ux.mjs can prove them.
  const [tt, setTt] = useState(initialTikTokForm);
  const [creator, setCreator] = useState(null);
  const [loadingCreator, setLoadingCreator] = useState(true);
  const [creatorError, setCreatorError] = useState(null);
  const [previewNotice, setPreviewNotice] = useState('');

  const loadCreator = useCallback(async () => {
    setLoadingCreator(true);
    setCreatorError(null);
    try {
      const res = await fetch('/api/social/tiktok/creator-info', { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (d && d.ok === false) {
        setCreator(null);
        setCreatorError(d);
        return;
      }
      setCreator(d);
      // Any level the account stopped offering can no longer be selected.
      setTt((s) => {
        if (!s.privacy) return s;
        const still = (d.privacyLevelOptions || []).includes(s.privacy);
        return still ? s : { ...s, privacy: '' };
      });
    } catch (err) {
      setCreator(null);
      setCreatorError({ ok: false, canPost: false, error: String(err?.message || err) });
    } finally {
      setLoadingCreator(false);
    }
  }, []);

  const ttBranded = Boolean(tt.commercialEnabled && tt.branded);
  const ttPrivacy = useMemo(
    () => resolvePrivacy(tt.privacy, creator, ttBranded),
    [tt.privacy, creator, ttBranded],
  );
  const ttValidation = useMemo(
    () => validateTikTokForm(tt, creator, { loadingCreator }),
    [tt, creator, loadingCreator],
  );
  const ttDeclaration = useMemo(
    () => declarationFor({ commercialEnabled: tt.commercialEnabled, yourBrand: tt.yourBrand, branded: tt.branded }),
    [tt.commercialEnabled, tt.yourBrand, tt.branded],
  );
  const ttInteractions = useMemo(() => interactionOptions(creator), [creator]);

  useEffect(() => { loadCreator(); }, [loadCreator, refreshKey]);

  // The exact file that would be uploaded is previewed before anything is sent
  // to TikTok, and its real duration is read from the loaded metadata. A file
  // picked from this machine previews from the object URL; a server-side path
  // streams back through /api/social/tiktok/preview.
  const ttPreviewSrc = useMemo(() => {
    const p = String(tt.videoPath || '').trim();
    return /\.(mp4|mov|webm|m4v|mkv)$/i.test(p)
      ? `/api/social/tiktok/preview?path=${encodeURIComponent(p)}`
      : null;
  }, [tt.videoPath]);

  const readVideoDuration = (e) => {
    const d = e.currentTarget?.duration;
    const secs = Number.isFinite(d) && d > 0 ? Math.round(d * 10) / 10 : null;
    setPreviewNotice(secs ? '' : 'Could not read that file’s length, so it cannot be checked against TikTok’s limit.');
    setTt((s) => ({ ...s, videoDurationSec: secs, videoErrored: false }));
  };

  const notePreviewError = () => {
    setPreviewNotice('That video could not be previewed — check the path points at a real file in the project folder.');
    setTt((s) => ({ ...s, videoDurationSec: null, videoErrored: true }));
  };

  const toggleBranded = (on) => {
    const nextPrivacy = on ? resolvePrivacy(tt.privacy, creator, true) : { value: tt.privacy, switched: false };
    setPreviewNotice(nextPrivacy.switched ? `${BRANDED_PRIVATE_HINT} — switched to ${privacyLabel(nextPrivacy.value)}.` : '');
    setTt((s) => ({ ...s, branded: on, privacy: nextPrivacy.value }));
  };

  const doTikTokPublish = async () => {
    // Guideline 5c: nothing leaves the app until every gate passes and consent
    // is explicit. Re-checked here, not only in the disabled prop — a disabled
    // attribute is not a guarantee if the handler can still be invoked.
    const form = { ...tt, privacy: ttPrivacy.value };
    const verdict = validateTikTokForm(form, creator, { loadingCreator });
    if (!verdict.ok) {
      setTt((s) => ({ ...s, status: 'error', publishId: null, result: { ok: false, error: verdict.errors.join('\n') } }));
      return;
    }
    const payload = buildTikTokPayload(form, creator);
    setTt((s) => ({ ...s, status: 'running', publishId: null, result: null }));
    try {
      const res = await fetch('/api/social/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: tt.caption, catalogueProduct, productTagMode, platforms: [payload], bossOverride: { acknowledged: ttBossOverride, reason: ttBossOverrideReason } }),
      });
      const d = await res.json();
      const r = (d.results || [])[0] || (d.error ? { ok: false, error: d.error } : { ok: false, error: 'No result' });
      setTt((s) => ({ ...s, status: 'done', result: r, publishId: r.id || null }));
      if (r.ok) pollTikTokStatus(r.id);
    } catch (err) {
      setTt((s) => ({ ...s, status: 'error', result: { ok: false, error: String(err?.message || err) } }));
    }
  };
  // TikTok processes uploads asynchronously — poll until it settles so the
  // publish status is honest rather than "sent, hope for the best".
  const pollTikTokStatus = async (publishId) => {
    if (!publishId) return;
    const deadline = Date.now() + 300000;
    const tick = async () => {
      try {
        const res = await fetch(`/api/tiktok/status?publish_id=${encodeURIComponent(publishId)}`);
        const d = await res.json();
        const st = d.ok === false ? (d.error || 'ERROR') : (d.status || 'unknown');
        setTt((s) => ({ ...s, result: { ...(s.result || {}), status: st } }));
        if (d.ok === false || st === 'PUBLISH_COMPLETE' || st === 'FAILED' || Date.now() > deadline) return;
        setTimeout(tick, 5000);
      } catch {
        if (Date.now() <= deadline) setTimeout(tick, 5000);
      }
    };
    setTimeout(tick, 3000);
  };

  const [schedule, setSchedule] = useState([]);
  const [schedAt, setSchedAt] = useState('');
  const [scheduleStatus, setScheduleStatus] = useState({ status: 'idle', error: '' });

  const [insights, setInsights] = useState({ status: 'idle', posts: [], analysis: null, error: '', fbConfigured: false });

  const [leadQ, setLeadQ] = useState('');
  const [leadSearch, setLeadSearch] = useState({ status: 'idle', groups: [], posts: [], groupId: null, view: 'my-groups', error: '', connect: false });
  const [leadStatus, setLeadStatus] = useState({ status: 'idle', error: '' });

  const [leadFeeds, setLeadFeeds] = useState([]);
  const [lfForm, setLfForm] = useState({ name: '', url: '', keywords: '' });
  const [lfMsg, setLfMsg] = useState({ status: 'idle', text: '' });
  const [leadSource, setLeadSource] = useState({ status: 'idle', text: '', error: '', candidates: [] });

  const [savedLeads, setSavedLeads] = useState([]);
  const [drafts, setDrafts] = useState({});
  const [showJunk, setShowJunk] = useState(false);

  const loadSavedLeads = async () => {
    try {
      const d = await (await fetch('/api/leads')).json();
      setSavedLeads(d.leads || []);
    } catch {}
  };
  useEffect(() => { loadSavedLeads(); }, []);
  useEffect(() => {
    (async () => {
      try {
        const d = await (await fetch('/api/social/digest')).json();
        if (d.ok) setDigest(d.latest || null);
      } catch {}
    })();
  }, []);

  const setLeadJunk = async (lead, junk) => {
    try {
      const d = await (await fetch('/api/leads', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ row: lead.row, status: junk ? 'junk' : 'new' }) })).json();
      if (d.ok) { setSavedLeads(d.leads || []); setDrafts((prev) => { const n = { ...prev }; delete n[lead.row]; return n; }); }
    } catch {}
  };

  const draftLead = async (lead) => {
    setDrafts((prev) => ({ ...prev, [lead.row]: { status: 'running', message: '' } }));
    try {
      const d = await (await fetch('/api/leads/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lead }) })).json();
      if (d.error) setDrafts((prev) => ({ ...prev, [lead.row]: { status: 'error', message: d.error } }));
      else setDrafts((prev) => ({ ...prev, [lead.row]: { status: 'done', message: d.message } }));
    } catch (err) { setDrafts((prev) => ({ ...prev, [lead.row]: { status: 'error', message: String(err?.message || err) } })); }
  };

  const useDraft = (message) => {
    setPostText(message);
  };

  const loadLeadFeeds = async () => {
    try {
      const d = await (await fetch('/api/leads/source')).json();
      setLeadFeeds(d.feeds || []);
    } catch {}
  };
  useEffect(() => { loadLeadFeeds(); }, []);

  const addLeadFeed = async () => {
    setLfMsg({ status: 'running', text: '' });
    try {
      const d = await (await fetch('/api/leads/source', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(lfForm) })).json();
      if (d.error) setLfMsg({ status: 'error', text: d.error });
      else { setLeadFeeds(d.feeds || []); setLfMsg({ status: 'done', text: '' }); setLfForm({ name: '', url: '', keywords: '' }); }
    } catch (err) { setLfMsg({ status: 'error', text: String(err?.message || err) }); }
  };

  const removeLeadFeed = async (id) => {
    try {
      const d = await (await fetch(`/api/leads/source?id=${encodeURIComponent(id)}`, { method: 'DELETE' })).json();
      setLeadFeeds(d.feeds || []);
    } catch {}
  };

  const runLeadSource = async () => {
    setLeadSource({ status: 'running', text: '', error: '', candidates: [] });
    try {
      const d = await (await fetch('/api/leads/source/run', { method: 'POST' })).json();
      if (d.error) setLeadSource({ status: 'error', text: '', error: d.error, candidates: [] });
      else setLeadSource({ status: 'done', text: `Scanned ${d.feeds} feed(s): ${d.saved} new lead(s) saved to CSV.`, error: '', candidates: d.candidates || [] });
    } catch (err) { setLeadSource({ status: 'error', text: '', error: String(err?.message || err), candidates: [] }); }
  };

  const [ksConfig, setKsConfig] = useState(null);
  const [ksKeywords, setKsKeywords] = useState('');
  const [ksSubs, setKsSubs] = useState('');
  const [ksMinScore, setKsMinScore] = useState(45);
  const [ksEn, setKsEn] = useState({ rss: true, reddit: true, x: false, facebook: true });
  const [ksRun, setKsRun] = useState({ status: 'idle', text: '', error: '', bySource: [], matches: [] });

  const [redditDraft, setRedditDraft] = useState({ url: '', text: '' });
  const [redditDraftStatus, setRedditDraftStatus] = useState({ busy: false, error: false, message: '' });

  const prepareRedditReply = async (event) => {
    event.preventDefault();
    setRedditDraftStatus({ busy: true, error: false, message: '' });
    try {
      const res = await fetch('/api/leads/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ redditThread: redditDraft }),
      });
      const result = await res.json();
      if (!res.ok || !result.ok) throw new Error(result.error || 'Unable to prepare a Reddit reply.');
      setRedditDraftStatus({ busy: false, error: false, message: result.duplicate
        ? 'This thread already has an outreach record.'
        : 'Draft saved in Owner Portal → Outreach.' });
      setRedditDraft({ url: '', text: '' });
    } catch (error) {
      setRedditDraftStatus({ busy: false, error: true, message: error.message });
    }
  };

  const loadKsConfig = async () => {
    try {
      const d = await (await fetch('/api/leads/search')).json();
      const c = d.config || {};
      setKsConfig(d);
      setKsMinScore(Number(c.minScore ?? 45));
      setKsKeywords(Object.entries(c.keywords || {}).flatMap(([, w]) => w).join(', '));
      setKsSubs((c.sources?.reddit?.subreddits || []).join(', '));
      const en = {};
      for (const name of ['rss', 'reddit', 'x', 'facebook']) en[name] = c.sources?.[name]?.enabled !== false;
      setKsEn(en);
    } catch {}
  };
  useEffect(() => { loadKsConfig(); }, []);

  const saveKsConfig = async () => {
    const kw = ksKeywords.split(',').map((s) => s.trim()).filter(Boolean);
    const cats = { ...(ksConfig?.config?.keywords || {}) };
    cats.buying = [...new Set([...(cats.buying || []), ...kw])];
    const body = {
      minScore: Number(ksMinScore) || 45,
      subreddits: ksSubs.split(',').map((s) => s.trim()).filter(Boolean),
      keywords: cats,
      enabled: ksEn,
    };
    try {
      const d = await (await fetch('/api/leads/search', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
      if (d.ok) loadKsConfig();
    } catch {}
  };

  const runKs = async (dryRun) => {
    setKsRun({ status: 'running', text: '', error: '', bySource: [], matches: [] });
    try {
      const d = await (await fetch('/api/leads/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dryRun }) })).json();
      if (d.error) setKsRun({ status: 'error', text: '', error: d.error });
      else setKsRun({ status: 'done', text: dryRun ? `Dry-run: ${d.scanned} posts scanned — ${d.matches?.length} UK/PC keyword match(es) found (not filed).` : `Sweep: ${d.scanned} posts scanned — ${d.filed} new lead(s) filed.`, bySource: Object.entries(d.bySource || {}).map(([k, v]) => ({ name: k, ...v })), matches: d.matches || [] });
    } catch (err) { setKsRun({ status: 'error', text: '', error: String(err?.message || err) }); }
  };

  const loadStatus = useCallback(async () => {
    try { const d = await (await fetch('/api/social/status')).json(); setStatus(d); } catch {}
  }, []);

  const [fbAppId, setFbAppId] = useState('');
  useEffect(() => {
    fetch('/api/config').then((r) => r.json()).then((d) => setFbAppId(d.facebookAppId || '')).catch(() => {});
  }, []);

  const [connecting, setConnecting] = useState(null);
  const popupRef = useRef(null);
  const reconnectRef = useRef(false);
  const connectedAtBeforeRef = useRef(0);

  const groupedConnectCards = useMemo(() => CONNECT_CARDS.map((card) => {
    const cfg = status?.[card.key] || {};
    const connected = Boolean(card.key === 'x' ? (status?.oauth?.connected?.x) : cfg.configured);

    const appOk = Boolean(status?.oauth?.appConfigured?.[card.authProvider]);
    const account = card.key === 'instagram'
      ? cfg.accountId
      : card.key === 'whatsapp'
        ? (cfg.phoneNumberId || 'Not configured')
        : cfg.displayName || cfg.pageName || cfg.username || cfg.name || cfg.pageId || cfg.accountId || cfg.author || '';
    return { ...card, connected, appOk, account, busy: connecting === card.authProvider };
  }), [connecting, status]);
  useEffect(() => { loadStatus(); }, [loadStatus, refreshKey]);
  const [authMsg, setAuthMsg] = useState(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('social') === 'connected') {
      setAuthMsg({ status: 'ok', text: `${params.get('provider') || 'Account'} connected — you can now publish.` });
    } else if (params.get('social') === 'error') {
      setAuthMsg({ status: 'error', text: `Connect failed: ${params.get('detail') || 'unknown error'}` });
    }
    if (params.get('social')) {
      window.history.replaceState({}, '', window.location.pathname);
      loadStatus();
    }
  }, [loadStatus]);

  const startConnect = (provider,shopping=false) => {
    setAuthMsg(null);
    if (!status?.oauth?.appConfigured?.[provider]) {
      setAuthMsg({ status: 'error', text: `Add ${provider} app credentials in Settings → Social → OAuth to enable one-click login.` });
      return;
    }
    reconnectRef.current = Boolean(status?.oauth?.connected?.[provider]);
    connectedAtBeforeRef.current = Number(status?.facebook?.connectedAt) || 0;
    setConnecting(provider);
    const popup = window.open(`/api/social/auth/${provider}${shopping?'?shopping=1':''}`, '_blank', 'width=640,height=720,popup=yes');
    popupRef.current = popup;
    if (!popup) {
      setConnecting(null);
      setAuthMsg({ status: 'error', text: 'Popup blocked. Allow popups for this site and try Connect again.' });
    }
  };

  const disconnectProvider = async (provider) => {
    try { await fetch(`/api/social/auth/${provider}/disconnect`, { method: 'POST' }); } catch {}
    setAuthMsg(null);
    loadStatus();
  };

  useEffect(() => {
    if (!connecting) return;
    let tries = 0;
    const t = setInterval(() => {
      tries += 1;
      if (reconnectRef.current) {
        // Reconnect: the OAuth round-trip completes inside the popup (callback writes the new token + connectedAt).
        // Finish when the popup closes, then confirm the connectedAt marker actually changed.
        if (popupRef.current?.closed) {
          fetch('/api/social/status').then((r) => r.json()).then((d) => {
            setStatus(d);
            const nowAt = Number(d?.facebook?.connectedAt) || 0;
            if (nowAt && nowAt !== connectedAtBeforeRef.current) {
              setAuthMsg({ status: 'ok', text: `${connecting} reconnected — fresh permissions applied.` });
            } else {
              setAuthMsg({ status: 'error', text: `Reconnect didn't complete — the popup closed before the new permissions were granted. Try again, and check the Valid OAuth Redirect URIs on the provider app if it keeps failing.` });
            }
            setConnecting(null);
          }).catch(() => {
            setConnecting(null);
            setAuthMsg({ status: 'error', text: 'Reconnect failed — couldn\'t verify the new token. Try again.' });
          });
          return;
        }
        if (tries > 90) {
          setConnecting(null);
          setAuthMsg({ status: 'error', text: 'Reconnect timed out. Close the popup and try again.' });
        }
        return;
      }
      fetch('/api/social/status').then((r) => r.json()).then((d) => {
        setStatus(d);
        if (d?.oauth?.connected?.[connecting]) {
          setAuthMsg({ status: 'ok', text: `${connecting} connected.` });
          setConnecting(null);
        } else if (tries > 60) {
          setConnecting(null);
          setAuthMsg({ status: 'error', text: 'Connect timed out. Close the popup and try again, or paste a manual token in Settings.' });
        }
      }).catch(() => { if (tries > 60) { setConnecting(null); setAuthMsg({ status: 'error', text: 'Connect timed out. Close the popup and try again.' }); } });
    }, 2000);
    return () => clearInterval(t);
  }, [connecting]);

  useEffect(() => {
    if (!prefill?.text || !prefill?.ts) return;
    setPostText(prefill.text);
    setImageUrl(prefill.imageUrl||'');setVideoUrl(prefill.videoUrl||'');setCatalogueProduct(prefill.product||null);setProductTagMode('auto');setBossOverride(false);setBossOverrideReason('');setTtBossOverride(false);setTtBossOverrideReason('');
    if(prefill.videoUrl)setTt(s=>({...s,videoPath:'public'+new URL(prefill.videoUrl,window.location.origin).pathname,caption:prefill.text}));
  }, [prefill?.ts]);

  const loadSchedule = async () => {
    try {
      const d = await (await fetch('/api/schedule')).json();
      setSchedule(d.schedule || []);
    } catch {}
  };
  useEffect(() => { loadSchedule(); fetch('/api/schedule/tick', { method: 'POST' }).then(loadSchedule).catch(() => {}); }, []);

  const addScheduled = async () => {
    if (!postText.trim() || !schedAt) return;
    setScheduleStatus({ status: 'running', error: '' });
    try {
      const d = await (await fetch('/api/schedule', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: postText, imageUrl, videoUrl, catalogueProduct, productTagMode, platforms, scheduledFor: schedAt }) })).json();
      if (d.error) { setScheduleStatus({ status: 'error', error: d.error }); return; }
      setSchedule(d.schedule || []);
      setScheduleStatus({ status: 'done', error: '' });
    } catch (err) { setScheduleStatus({ status: 'error', error: String(err?.message || err) }); }
  };

  const cancelScheduled = async (id) => {
    try {
      const d = await (await fetch(`/api/schedule?id=${encodeURIComponent(id)}`, { method: 'DELETE' })).json();
      setSchedule(d.schedule || []);
    } catch {}
  };

  const [editing, setEditing] = useState(null);

  const saveScheduled = async () => {
    if (!editing?.message.trim()) return;
    setScheduleStatus({ status: 'running', error: '' });
    try {
      const d = await (await fetch('/api/schedule', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(editing) })).json();
      if (d.error) { setScheduleStatus({ status: 'error', error: d.error }); return; }
      setSchedule(d.schedule || []);
      setEditing(null);
      setScheduleStatus({ status: 'done', error: '' });
    } catch (err) { setScheduleStatus({ status: 'error', error: String(err?.message || err) }); }
  };

  const refreshInsights = async () => {
    setInsights((s) => ({ ...s, status: 'running', error: '' }));
    try {
      const d = await (await fetch('/api/social/insights?refresh=1')).json();
      setInsights((s) => ({ ...s, status: 'done', posts: d.posts || [], fbConfigured: d.fbConfigured, error: d.posts?.some?.((p) => p.insightsError) ? 'Some insights could not be fetched (Facebook permission).' : '' }));
    } catch (err) { setInsights((s) => ({ ...s, status: 'error', error: String(err?.message || err) })); }
  };
  useEffect(() => { refreshInsights(); }, []);

  const analyzePerformance = async () => {
    setInsights((s) => ({ ...s, analysis: null, error: '' }));
    try {
      const d = await (await fetch('/api/social/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ posts: insights.posts.filter((p) => p.insights) }) })).json();
      if (d.error) { setInsights((s) => ({ ...s, error: d.error })); return; }
      setInsights((s) => ({ ...s, analysis: d.analysis }));
    } catch (err) { setInsights((s) => ({ ...s, error: String(err?.message || err) })); }
  };

  const togglePlatform = useCallback((id) => {
    setPlatforms((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
  }, []);

  const [dmChannel, setDmChannel] = useState('whatsapp');
  const [dmRecipient, setDmRecipient] = useState('');
  const [dmMessage, setDmMessage] = useState('');
  const [dmTemplate, setDmTemplate] = useState('');
  const [dmSending, setDmSending] = useState(false);
  const [dmResult, setDmResult] = useState(null);
  const [dmTemplates, setDmTemplates] = useState([]);
  const [waSetupOpen, setWaSetupOpen] = useState(false);
  const [waForm, setWaForm] = useState({ waToken: '', waPhoneNumberId: '', waBusinessAccountId: '' });

  useEffect(() => {
    if (dmChannel !== 'whatsapp' || !status?.whatsapp?.configured) { setDmTemplates([]); return; }
    fetch('/api/social/message?channel=whatsapp-templates').then((r) => r.json()).then((d) => setDmTemplates(d.templates || [])).catch(() => setDmTemplates([]));
  }, [dmChannel, status?.whatsapp?.configured]);

  const saveWhatsApp = async () => {
    setDmResult(null);
    try {
      const res = await fetch('/api/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(waForm) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setDmResult({ ok: false, text: d.error || 'Failed to save WhatsApp settings.' }); return; }
      setWaSetupOpen(false);
      setWaForm({ waToken: '', waPhoneNumberId: '', waBusinessAccountId: '' });
      loadStatus();
    } catch (err) { setDmResult({ ok: false, text: String(err?.message || err) }); }
  };

  const sendDm = async () => {
    if (!dmMessage.trim() && !dmTemplate) return;
    setDmSending(true);
    setDmResult(null);
    try {
      const body = dmChannel === 'messenger'
        ? { channel: 'messenger', recipientId: dmRecipient, message: dmMessage }
        : { channel: 'whatsapp', to: dmRecipient, message: dmMessage, templateName: dmTemplate, templateLanguage: dmTemplates.find((t) => t.name === dmTemplate)?.language || 'en_US' };
      const d = await (await fetch('/api/social/message', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
      setDmResult(d.ok ? { ok: true, text: `Sent to ${dmRecipient} (${d.id || 'ok'})` } : { ok: false, text: d.error });
    } catch (err) { setDmResult({ ok: false, text: String(err?.message || err) }); }
    setDmSending(false);
  };

  const subscribeMessenger = async () => {
    setDmResult(null);
    try {
      const d = await (await fetch('/api/social/messenger/subscribe', { method: 'POST' })).json();
      setDmResult(d.ok ? { ok: true, text: 'Messenger subscribed — your page can now receive messages.' } : { ok: false, text: d.error });
    } catch (err) { setDmResult({ ok: false, text: String(err?.message || err) }); }
  };

    const publish = async () => {
      if (!postText.trim()) return;
      setPublishing(true);
      setResults([]);
      try {
        const res = await fetch('/api/social/publish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: postText, imageUrl, videoUrl, catalogueProduct, productTagMode, platforms: platforms.map((id) => (id === 'facebook-group' ? { id, groupId } : id)), bossOverride: { acknowledged: bossOverride, reason: bossOverrideReason } }) });
        const d = await res.json();
        setResults(d.error ? [{ platform: 'all', ok: false, error: d.error }] : d.results || []);
        if (d.bossOverrideApplied) setBossOverride(false);
      } catch (err) { setResults([{ platform: 'all', ok: false, error: String(err?.message || err) }]); }
      setPublishing(false);
    };

  const searchMyGroups = async () => {
    setLeadSearch({ status: 'running', groups: [], posts: [], groupId: null, view: 'my-groups', error: '', connect: false });
    try {
      const res = await fetch('/api/social/search?myGroups=1&limit=500');
      const d = await res.json().catch(() => ({}));
      setLeadSearch({ status: 'done', groups: d.groups || [], posts: [], groupId: null, view: 'my-groups', error: d.error || '', connect: !!d.connect });
    } catch (err) { setLeadSearch({ status: 'done', groups: [], posts: [], groupId: null, view: 'my-groups', error: String(err?.message || err), connect: false }); }
  };

  // Auto-load "My groups" once Facebook is confirmed connected so the lead finder opens with Simon's own groups ready to scan.
  useEffect(() => {
    if (!status?.facebook?.configured || !status?.facebook?.userToken) return;
    let cancelled = false;
    fetch('/api/social/search?myGroups=1&limit=500')
      .then((r) => r.json()).then((d) => {
        if (cancelled) return;
        setLeadSearch((s) => (s.status === 'running' ? s : { ...s, status: 'done', groups: d.groups || [], view: 'my-groups', error: d.error || '', connect: !!d.connect }));
      }).catch(() => {});
    return () => { cancelled = true; };
  }, [status?.facebook?.configured, status?.facebook?.userToken]);

  const searchLeads = async () => {
    if (!leadQ.trim()) return;
    setLeadSearch({ status: 'running', groups: [], posts: [], groupId: null, view: 'search', error: '', connect: false });
    try {
      const res = await fetch(`/api/social/search?q=${encodeURIComponent(leadQ)}`);
      const d = await res.json().catch(() => ({}));
      setLeadSearch({ status: 'done', groups: d.groups || [], posts: [], groupId: null, view: 'search', error: d.error || '', connect: !!d.connect });
    } catch (err) { setLeadSearch({ status: 'done', groups: [], posts: [], groupId: null, view: 'search', error: String(err?.message || err), connect: false }); }
  };

  const openGroup = async (gid, gname) => {
    setLeadSearch((s) => ({ ...s, status: 'running', groupId: gid, groupName: gname, view: 'feed', posts: [], error: '', connect: false }));
    try {
      const res = await fetch(`/api/social/search?groupId=${encodeURIComponent(gid)}`);
      const d = await res.json().catch(() => ({}));
      setLeadSearch((s) => ({ ...s, status: 'done', posts: d.posts || [], error: d.error || '', connect: !!d.connect }));
    } catch (err) { setLeadSearch((s) => ({ ...s, status: 'done', error: String(err?.message || err), connect: false })); }
  };

  const saveLead = async (post, group) => {
    setLeadStatus({ status: 'running', error: '' });
    try {
      const d = await (await fetch('/api/social/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
          lead: {
            platform: 'facebook',
            source: 'group-post',
            leadName: post?.from?.name || '',
            url: post?.permalink_url || '',
            groupId: group?.id || leadSearch.groupId || '',
            groupName: group?.name || leadSearch.groupName || '',
            messageSnippet: post?.message || '',
          },
      }) })).json();
      setLeadStatus(d.error ? { status: 'error', error: d.error } : { status: 'done', error: '' });
    } catch (err) { setLeadStatus({ status: 'error', error: String(err?.message || err) }); }
  };

  const PlatformChip = memo(function PlatformChip({ id, label, needsGroup, selected, onToggle }) {
    return (
      <button type="button" onClick={() => onToggle(id)}
        className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${selected ? 'bg-[var(--pctg-primary)] border-[var(--pctg-primary)] text-white' : 'border-slate-700 text-slate-400 hover:border-slate-500'}`}>
        {label}{needsGroup && <span className="opacity-70"> (group)</span>}
      </button>
    );
  });

  return (
    <div className="space-y-6">
      {authMsg && (
        <div className={`text-xs rounded-lg p-3 border ${authMsg.status === 'ok' ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>{authMsg.text}</div>
      )}
      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-4 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-200">Daily social digest</span>
          <button
            disabled={digestBusy}
            onClick={async () => {
              setDigestBusy(true);
              try {
                const r = await fetch('/api/social/digest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ interactions: [] }) });
                const d = await r.json();
                if (d.ok) setDigest(d.digest);
              } catch {}
              setDigestBusy(false);
            }}
            className="text-[11px] px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 disabled:opacity-50"
          >{digestBusy ? 'Generating…' : 'Generate (no interactions)'}</button>
        </div>
        {digest ? (
          <p className="text-xs text-slate-300 leading-relaxed">{digest.summary}</p>
        ) : (
          <p className="text-xs text-slate-500">No digest yet. Generate one after social interactions are recorded.</p>
        )}
        {digest && <div className="text-[10px] text-slate-500">{digest.interactions} interaction(s) · {digest.generatedAt?.slice(0, 19).replace('T', ' ')}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-3 border border-slate-800 bg-slate-900/50 rounded-xl p-4">
        <div className="flex-1 min-w-0">
          <div className="text-sm text-slate-200">Facebook Login for the Web (JS SDK)</div>
          <div className="text-[11px] text-slate-500">Popup connect — loads <span className="font-mono text-[#8ecbff]">connect.facebook.net/en_US/sdk.js</span> with App ID <span className="font-mono text-[#8ecbff]">{fbAppId || '…'}</span> on Graph <span className="font-mono text-[#8ecbff]">v21.0</span>, then grants the full publish + insights + IG scopes in one tap.</div>
        </div>
        <FacebookSdkConnect
          appId={fbAppId}
          onConnected={() => { loadStatus(); setAuthMsg({ status: 'ok', text: 'Facebook connected via JS SDK — page + Instagram tokens stored.' }); }}
          onError={(msg) => setAuthMsg({ status: 'error', text: `Facebook SDK connect failed: ${msg}` })}
        />
      </div>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {enabledOnly(groupedConnectCards).map((card) => {
          const cfg = status?.[card.key] || {};
          return (
            <div key={card.key} className="border border-slate-800 bg-slate-900/50 rounded-xl p-4">
              <div className="flex items-center gap-3">
                <span className={`w-2.5 h-2.5 rounded-full ${card.connected ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-slate-200 capitalize">{card.label}</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {card.connected
                      ? (card.key === 'x' && status?.oauth?.connected?.xReadOnly
                          ? 'Connected (read-only bearer — cannot post). Reconnect to enable posting.'
                          : (card.account || 'Connected'))
                      : (card.key === 'instagram' || card.key === 'messenger' ? 'Needs a linked Facebook login' : card.key === 'whatsapp' ? 'Needs WhatsApp Business API token' : 'Not connected')}
                  </div>
                </div>
              </div>
              {(card.key === 'instagram' || card.key === 'messenger') && card.connected && !cfg.oauth && <div className="mt-1 text-[10px] text-slate-400">uses page token</div>}
              <div className="mt-3 flex gap-2 items-center">
                {card.connected && card.key !== 'whatsapp' ? (
                  <>
                    <button onClick={() => startConnect(card.authProvider)} disabled={card.busy} className="text-[11px] px-2.5 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] text-white rounded-md flex items-center gap-1.5 disabled:opacity-50">
                      {card.busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <ExternalLink className="w-3 h-3" />} Reconnect
                    </button>
                    <button onClick={() => disconnectProvider(card.authProvider)} className="text-[11px] px-2.5 py-1.5 bg-slate-800 hover:bg-rose-500/20 text-slate-300 hover:text-rose-300 rounded-md">Disconnect</button>
                  </>
                ) : (
                  <button onClick={() => (card.manual ? setWaSetupOpen((v) => !v) : startConnect(card.authProvider))} disabled={card.busy && !card.manual} className="text-[11px] px-2.5 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] text-white rounded-md flex items-center gap-1.5 disabled:opacity-50">
                    {card.busy && !card.manual ? <Loader2 className="w-3 h-3 animate-spin" /> : <ExternalLink className="w-3 h-3" />} {card.manual ? (card.connected ? 'Edit' : 'Configure') : 'Connect'}
                  </button>
                )}
                {(card.key === 'instagram' || card.key === 'messenger') && card.connected && cfg.oauth && <span className="text-[10px] text-slate-500">via Facebook login</span>}
              </div>
              {card.manual && waSetupOpen && (
                <div className="mt-3 space-y-2 border-t border-slate-800 pt-3">
                  <input type="password" value={waForm.waToken} onChange={(e) => setWaForm((p) => ({ ...p, waToken: e.target.value }))} placeholder={cfg.tokenMasked || 'WhatsApp API token (system user)…'} className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-[11px] font-mono text-slate-300 focus:outline-none focus:border-[var(--pctg-primary)]" />
                  <input value={waForm.waPhoneNumberId} onChange={(e) => setWaForm((p) => ({ ...p, waPhoneNumberId: e.target.value }))} placeholder={cfg.phoneNumberId || 'Phone number ID…'} className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-[11px] font-mono text-slate-300 focus:outline-none focus:border-[var(--pctg-primary)]" />
                  <input value={waForm.waBusinessAccountId} onChange={(e) => setWaForm((p) => ({ ...p, waBusinessAccountId: e.target.value }))} placeholder="Business account ID (for templates)…" className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-[11px] font-mono text-slate-300 focus:outline-none focus:border-[var(--pctg-primary)]" />
                  <button onClick={saveWhatsApp} className="w-full text-[11px] px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-md">Save WhatsApp settings</button>
                </div>
              )}
              {!card.appOk && !card.connected && card.key !== 'whatsapp' && <div className="mt-2 text-[10px] text-slate-400">Add app credentials in Settings → Social → OAuth to enable one-click login.</div>}
              {card.key === 'whatsapp' && !card.connected && <div className="mt-2 text-[10px] text-slate-400">Meta Business → WhatsApp → API setup → get your token + phone number ID.</div>}
            </div>
          );
        })}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <PanelLabel>Publish a post</PanelLabel>
        {catalogueProduct&&<div className="space-y-2 rounded-lg border border-lime-500/40 p-3"><p className="text-sm text-lime-100">Product advert: {catalogueProduct.title} · £{Number(catalogueProduct.price).toLocaleString('en-GB',{minimumFractionDigits:2})}</p><a className="break-all text-xs text-lime-300 underline" href={catalogueProduct.url} target="_blank" rel="noreferrer">Selected configuration purchase link</a><label className="block text-xs">Shopping tag behaviour<select className="ml-2 rounded border border-slate-600 bg-slate-950 p-2" value={productTagMode} onChange={e=>setProductTagMode(e.target.value)}><option value="auto">Include link; add native product tag where available</option><option value="required">Require native product tag; block unsupported channels</option><option value="off">Product link only</option></select></label><p className="text-xs text-slate-400">Aigen rechecks the product and price before posting. Native Instagram image tags need a matching product in the connected shop. Meta must also grant the app product-tagging permission. Video and other unsupported shopping tags are reported explicitly.</p><button type="button" className="mr-4 text-xs underline text-lime-200" onClick={()=>startConnect('facebook',true)}>Connect Instagram shopping tags</button><button type="button" className="text-xs underline text-slate-400" onClick={()=>setCatalogueProduct(null)}>Detach product and use the general composer</button></div>}
        <textarea value={postText} onChange={(e) => setPostText(e.target.value)} placeholder="Write or paste the post to publish (use content from the Marketing Suite, build marketing, or an advert)…" className="w-full h-32 bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] resize-none" />
        <div className="grid sm:grid-cols-2 gap-3">
          <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="Optional image URL (required for Instagram / FB photo)" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-300 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="Optional video URL (Instagram Reels — takes priority over image)" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-300 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <input value={groupId} onChange={(e) => setGroupId(e.target.value)} placeholder="Facebook group ID (for group posts)" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-300 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
        </div>
<div className="flex flex-wrap gap-2">
          {/* publishEnabledOnly, not enabledOnly: X stays in the CONNECT cards
              above because we still use it for lead generation, but it must not
              be offered as a publishing target - every X post is billed and a
              link post costs $0.200. Hiding it here is the difference between
              "you chose not to" and "the app offered you a bill". */}
          {publishEnabledOnly(SOCIAL_PLATFORMS).map((platform) => (
            <PlatformChip key={platform.id} id={platform.id} label={platform.label} needsGroup={platform.needsGroup} selected={platforms.includes(platform.id)} onToggle={togglePlatform} />
          ))}
        </div>
        {publishingDisabledPlatforms().length > 0 && (
          <p className="text-[11px] text-[var(--pctg-muted)]">
            Publishing is switched off for {publishingDisabledPlatforms().join(', ')} — still used for lead generation, but X bills every post (a link post is $0.200), so the posting lane is off. You can still tick it in a saved draft; it will report the reason instead of failing at the API.
          </p>
        )}
        <div className="flex items-center gap-3">
          {/* BOSS OVERRIDE (CEO decision, 2026-10-05). The integrity test is a machine
              opinion; on a post the Boss wrote by hand he outranks it. One control, not
              two: ticking it reveals the reason field. It resets to OFF after a
              successful publish, so it cannot stay ticked and silently wave through
              later posts - a gate only works if it has to be asked for each time. */}
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            <input type="checkbox" checked={bossOverride} onChange={(e) => setBossOverride(e.target.checked)} className="accent-amber-400" />
            <span>Boss override &mdash; publish even if the quality gate fails</span>
          </label>
          <button onClick={publish} disabled={publishing || !postText.trim()} className="px-5 py-2.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg font-medium text-sm flex items-center gap-2 disabled:opacity-50">
            {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />} Publish
          </button>
          {!status?.facebook?.configured && <span className="text-[11px] text-slate-500">Connect a platform above, or add tokens in Settings.</span>}
        </div>
        {results.length > 0 && (
          <div className="space-y-2">
            {results.map((r, i) => (
              <div key={i} className={`text-xs rounded-lg p-2 border ${r.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>
                <span className="font-medium capitalize">{r.platform === 'all' ? 'Publish' : r.platform.replace('-', ' ')}</span>: {r.ok ? `Published (${r.id || 'ok'})` : r.error}{r.productTag?.notice&&<p className="mt-1 text-slate-300">{r.productTag.notice}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-3">
          <PanelLabel>Publish to TikTok (Content Posting API)</PanelLabel>
          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${status?.tiktok?.configured ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-700 text-slate-300'}`}>{status?.tiktok?.configured ? `Connected${status?.tiktok?.displayName ? ' — ' + status.tiktok.displayName : ''}` : 'Not connected'}</span>
        </div>
        {/* Guideline 1a: the screen must show which TikTok account is being posted to. */}
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-3">
          {loadingCreator && (
            <div className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking your TikTok account…</div>
          )}
          {!loadingCreator && creator && creator.ok !== false && (
            <div className="flex items-center gap-3">
              {creator.avatarUrl ? (
                <img src={creator.avatarUrl} alt="" className="w-9 h-9 rounded-full object-cover border border-slate-700" />
              ) : (
                <span className="w-9 h-9 rounded-full bg-slate-800 border border-slate-700" />
              )}
              <div className="min-w-0">
                <div className="text-sm text-slate-100 truncate">{creator.nickname || 'TikTok account'}{creator.username ? ` @${creator.username}` : ''}</div>
                <div className="text-[11px] text-slate-500">
                  Posting to this account
                  {creator.maxVideoPostDurationSec ? ` · max video ${creator.maxVideoPostDurationSec}s` : ''}
                  {tt.videoDurationSec ? ` · your clip is ${tt.videoDurationSec}s` : ''}
                </div>
              </div>
              <button type="button" onClick={loadCreator} className="ml-auto text-[11px] px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md flex items-center gap-1.5">
                <RefreshCw className="w-3 h-3" /> Refresh
              </button>
            </div>
          )}
          {!loadingCreator && creatorError && (
            <div className="text-xs text-rose-300">
              <div>{creatorError.quotaExceeded
                ? 'TikTok says this account has hit its posting limit for now. Try again later.'
                : creatorError.unauthenticated
                  ? `TikTok isn’t connected: ${creatorError.error}`
                  : `Couldn’t read your TikTok details: ${creatorError.error}`}</div>
              <div className="text-[11px] text-slate-500 mt-1">Publishing stays switched off until this is sorted — nothing gets uploaded in the meantime.</div>
              <button type="button" onClick={loadCreator} className="mt-2 text-[11px] px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md flex items-center gap-1.5">
                <RefreshCw className="w-3 h-3" /> Try again
              </button>
            </div>
          )}
        </div>

        <input value={tt.videoPath} onChange={(e) => setTt((s) => ({ ...s, videoPath: e.target.value, videoErrored: false }))} placeholder="Video file path (e.g. public/generated/advert-xxx.mp4)" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-300 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />

        {/* Guideline 5a: preview the to-be-posted content, and read its real length. */}
        {ttPreviewSrc && (
          <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-2">
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <span>Preview — this is exactly what goes up, no watermark or branding added.</span>
              {tt.videoDurationSec ? <span className="ml-auto font-mono">{tt.videoDurationSec}s</span> : <Loader2 className="ml-auto w-3 h-3 animate-spin" />}
            </div>
            <video key={ttPreviewSrc} src={ttPreviewSrc} controls preload="metadata" onLoadedMetadata={readVideoDuration} onError={notePreviewError} className="w-full max-h-72 rounded-md bg-black" />
            {previewNotice && <div className="text-[11px] text-amber-300">{previewNotice}</div>}
          </div>
        )}

        <textarea value={tt.caption} onChange={(e) => setTt((s) => ({ ...s, caption: e.target.value }))} placeholder="TikTok caption (title + hashtags)…" rows={3} className="w-full bg-slate-950 border border-slate-800 rounded-lg p-3 text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] resize-none" />

        {/* Guideline 2b: options come from privacy_level_options, and there is NO default. */}
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block">
            <span className="text-[11px] text-slate-500 uppercase tracking-wider">Who can watch this</span>
            <select
              value={ttPrivacy.value}
              onChange={(e) => setTt((s) => ({ ...s, privacy: e.target.value }))}
              className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-[var(--pctg-primary)]"
            >
              <option value="" disabled>Choose who can watch…</option>
              {privacyOptions(creator, ttBranded).options.map((o) => (
                <option key={o.value} value={o.value} disabled={o.disabled} title={o.disabledReason || undefined}>{o.label}{o.disabled ? ' — unavailable' : ''}</option>
              ))}
            </select>
          </label>
        </div>

        {/* AIGC disclosure. UNCHECKED and not asserted by default: this app posts
            filmed gaming-build video, so pre-checking this would tell TikTok the
            clip is AI-generated when it is not - a false declaration, plus an
            AI label on the creator's video that they never asked for. It is a
            per-post claim the person uploading makes about their own footage. */}
        <label className="flex items-start gap-2 text-xs text-slate-400">
          <input
            type="checkbox"
            checked={tt.isAigc === true}
            onChange={(e) => setTt((s) => ({ ...s, isAigc: e.target.checked ? true : undefined }))}
            className="mt-0.5 accent-[var(--pctg-primary)]"
          />
          <span>
            This video is AI-generated
            <span className="block text-[11px] text-slate-500">
              Tick this only if the footage was generated by AI. TikTok applies an AI content label when you do.
            </span>
          </span>
        </label>
        {ttPrivacy.switched && <div className="text-[11px] text-amber-300">{ttPrivacy.reason} — switched to {privacyLabel(ttPrivacy.value)}.</div>}

        {/* Guideline 2c: none checked by default; greyed out where the creator disabled them. */}
        <fieldset className="space-y-2">
          <legend className="text-[11px] text-slate-500 uppercase tracking-wider">Interactions</legend>
          <div className="flex flex-wrap gap-4">
            {ttInteractions.map((opt) => (
              <label
                key={opt.key}
                title={opt.creatorBlocked ? opt.reason : undefined}
                className={`flex items-center gap-2 text-xs ${opt.creatorBlocked ? 'text-slate-600 cursor-not-allowed' : 'text-slate-300 cursor-pointer'}`}
              >
                <input
                  type="checkbox"
                  checked={Boolean(tt[opt.key])}
                  disabled={opt.creatorBlocked}
                  onChange={(e) => setTt((s) => ({ ...s, [opt.key]: e.target.checked }))}
                  className="accent-[var(--pctg-primary)] disabled:opacity-40 disabled:cursor-not-allowed"
                />
                {opt.label}
              </label>
            ))}
          </div>
          {ttInteractions.some((o) => o.creatorBlocked) && (
            <p className="text-[11px] text-slate-500">{ttInteractions.filter((o) => o.creatorBlocked).map((o) => o.reason).join(' ')}</p>
          )}
        </fieldset>

        {/* Guideline 3a: commercial disclosure OFF by default; at least one option required when on. */}
        <div className="rounded-lg border border-slate-800 bg-slate-950 p-3 space-y-2">
          <label title={COMMERCIAL_HOVER_HINT} className="flex items-center gap-2 text-xs text-slate-300 cursor-help">
            <input
              type="checkbox"
              checked={tt.commercialEnabled}
              onChange={(e) => {
                const on = e.target.checked;
                setPreviewNotice('');
                setTt((s) => ({ ...s, commercialEnabled: on, yourBrand: on ? s.yourBrand : false, branded: on ? s.branded : false }));
              }}
              className="accent-[var(--pctg-primary)]"
            />
            <span className="group relative">
              This post is commercial content
              <span role="tooltip" className="pointer-events-none absolute left-0 top-6 z-10 hidden group-hover:block whitespace-nowrap rounded-md bg-slate-800 border border-slate-700 px-2 py-1 text-[11px] text-slate-200 shadow-lg">{COMMERCIAL_HOVER_HINT}</span>
            </span>
          </label>
          {tt.commercialEnabled && (
            <>
              <div className="flex flex-wrap gap-4 pl-6">
                {[
                  { key: 'yourBrand', label: 'Your brand', on: tt.yourBrand },
                  { key: 'branded', label: 'Branded content', on: tt.branded },
                ].map((opt) => (
                  <label key={opt.key} className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={opt.on}
                      onChange={(e) => (opt.key === 'branded' ? toggleBranded(e.target.checked) : setTt((s) => ({ ...s, [opt.key]: e.target.checked })))}
                      className="accent-[var(--pctg-primary)]"
                    />
                    {opt.label}
                  </label>
                ))}
              </div>
              {commercialLabel({ yourBrand: tt.yourBrand, branded: tt.branded }) ? (
                <p className="pl-6 text-[11px] text-[#b6e0ff]">{commercialLabel({ yourBrand: tt.yourBrand, branded: tt.branded })}</p>
              ) : (
                <p className="pl-6 text-[11px] text-amber-300">{COMMERCIAL_HOVER_HINT}</p>
              )}
            </>
          )}
        </div>

        {/* Guideline 2c note + 4: the declaration, with real links, sits BEFORE the publish button. */}
        <p className="text-[11px] text-slate-400">
          {ttDeclaration.segments.map((seg, i) => (seg.href
            ? <a key={i} href={seg.href} target="_blank" rel="noreferrer" className="text-[#8ecbff] underline underline-offset-2 hover:text-[var(--pctg-primary)]">{seg.text}</a>
            : <span key={i}>{seg.text}</span>))}
        </p>

        {/* Guideline 5c: explicit consent before anything is sent. */}
        <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
          <input type="checkbox" checked={tt.consentGiven} onChange={(e) => setTt((s) => ({ ...s, consentGiven: e.target.checked }))} className="mt-0.5 accent-[var(--pctg-primary)]" />
          <span>I’m happy for this video to be uploaded and published to the TikTok account above, exactly as previewed.</span>
        </label>

        {!ttValidation.ok && (
          <ul className="space-y-1">
            {ttValidation.errors.map((e, i) => <li key={i} className="text-[11px] text-amber-300">· {e}</li>)}
          </ul>
        )}
        {creator && creator.canPost === false && (
          <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">TikTok won’t let this account post right now — try again later.</div>
        )}

          {/* BOSS OVERRIDE for the TikTok box specifically (CEO decision, 2026-10-05).
              Separate from the general composer's control because TikTok has its own
              publish path and consent gate - a control on one does nothing for the
              other, which is exactly what the Boss spotted. Still requires explicit
              acknowledgement, is recorded by publisher.js, and never applies to an
              auto-generated or scheduled post. */}
          <label className="flex items-start gap-2 text-xs text-amber-200 cursor-pointer">
            <input
              type="checkbox"
              checked={ttBossOverride}
              onChange={(e) => setTtBossOverride(e.target.checked)}
              className="mt-0.5 accent-amber-400"
            />
            <span>
              Boss override &mdash; publish to TikTok even if the quality gate fails
              <span className="block text-[11px] text-amber-300/80">
                The integrity test still runs and its issues are recorded against the post. Manual posts only.
              </span>
            </span>
          </label>
          {ttBossOverride && (
            <input
              value={ttBossOverrideReason}
              onChange={(e) => setTtBossOverrideReason(e.target.value)}
              placeholder="Reason (recorded against the post) - e.g. specs and price checked by hand"
              className="w-full rounded border border-amber-500/30 bg-slate-950 px-2 py-1 text-[11px] text-amber-100 placeholder-slate-500"
            />
          )}

          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={doTikTokPublish} disabled={tt.status === 'running' || !ttValidation.ok} className="px-5 py-2.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg font-medium text-sm flex items-center gap-2 disabled:opacity-50">
              {tt.status === 'running' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Share2 className="w-4 h-4" />} Publish to TikTok
            </button>
          {tt.publishId && <span className="text-[11px] text-slate-400 font-mono">publish_id: {tt.publishId}</span>}
          {/* Guideline 5d: processing delay notice. */}
          <span className="text-[11px] text-slate-500">{PROCESSING_NOTICE}</span>
        </div>
        {tt.result && (
          <div className={`text-xs rounded-lg p-2 border ${tt.result.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`} style={{ whiteSpace: 'pre-wrap' }}>
            {tt.result.ok
              ? `Published — publish_id: ${tt.result.id || tt.result.publishId}${tt.result.status ? `\nStatus: ${tt.result.status}` : ''}`
              : tt.result.error || JSON.stringify(tt.result)}
          </div>
        )}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <PanelLabel>Schedule</PanelLabel>
        <p className="text-[11px] text-slate-500">The post above is used as the scheduled content. Due posts publish automatically the next time the app ticks (opening this tab or pressing the button).</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <input type="datetime-local" value={schedAt} onChange={(e) => setSchedAt(e.target.value)} className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-[var(--pctg-primary)] [color-scheme:dark]" />
          <button onClick={addScheduled} disabled={scheduleStatus.status === 'running' || !postText.trim() || !schedAt} className="px-4 py-2 bg-[var(--pctg-primary)]/80 hover:bg-[#e0313f] rounded-lg text-sm font-medium disabled:opacity-50">Add to schedule</button>
        </div>
        {scheduleStatus.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{scheduleStatus.error}</div>}
        {schedule.length > 0 && (
          <div className="space-y-2">
            {schedule.map((s) => (
              <div key={s.id} className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                {editing?.id === s.id ? (
                  <div className="space-y-2">
                    <textarea value={editing.message} onChange={(e) => setEditing((prev) => ({ ...prev, message: e.target.value }))} rows={3} className="w-full bg-slate-900 border border-slate-700 rounded-md p-2 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)] resize-none" />
                    <div className="flex items-center gap-2 flex-wrap">
                      <input type="datetime-local" value={editing.scheduledFor} onChange={(e) => setEditing((prev) => ({ ...prev, scheduledFor: e.target.value }))} className="bg-slate-900 border border-slate-700 rounded-md px-2 py-1.5 text-xs text-slate-300 focus:outline-none [color-scheme:dark]" />
                      <button onClick={saveScheduled} disabled={scheduleStatus.status === 'running'} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md disabled:opacity-50">Save</button>
                      <button onClick={() => setEditing(null)} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    {(s.imageUrl || s.videoUrl) && (
                      <div className="w-14 h-14 shrink-0 rounded-md overflow-hidden bg-slate-800">
                        {s.videoUrl ? (
                          <SafeMedia type="video" src={s.videoUrl} muted playsInline compact className="w-full h-full object-cover" />
                        ) : (
                          <SafeMedia type="image" src={s.imageUrl} compact className="w-full h-full object-cover" />
                        )}
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-xs text-slate-300 truncate">{s.message}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {new Date(s.scheduledFor).toLocaleString()} · {s.platforms.map((p) => (typeof p === 'string' ? p : p.id)).join(', ')}
                        {s.publishedAt && ` · published ${new Date(s.publishedAt).toLocaleString()}`}
                        {s.error && ` · ${s.error}`}
                      </div>
                    </div>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${s.status === 'published' ? 'bg-emerald-500/20 text-emerald-300' : s.status === 'partial' ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40' : s.status === 'error' ? 'bg-rose-500/20 text-rose-300' : s.status === 'publishing' ? 'bg-sky-500/20 text-sky-300' : 'bg-slate-700 text-slate-300'}`}>{s.status === 'partial' ? 'partial' : s.status}</span>
                    {s.status !== 'published' && (
                      <button onClick={() => setEditing({ id: s.id, message: s.message, scheduledFor: toLocalDatetime(s.scheduledFor), platforms: s.platforms, imageUrl: s.imageUrl, videoUrl: s.videoUrl })} className="text-slate-500 hover:text-[#e0313f]" title="Edit post or time"><Pencil className="w-4 h-4" /></button>
                    )}
                    {s.status !== 'published' && s.status !== 'publishing' && <button onClick={() => cancelScheduled(s.id)} className="text-slate-500 hover:text-rose-400" title="Delete"><Trash2 className="w-4 h-4" /></button>}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <PanelLabel>Direct messages — Messenger &amp; WhatsApp</PanelLabel>
          <div className="flex gap-1.5">
            {['messenger', 'whatsapp'].map((ch) => (
              <button key={ch} onClick={() => { setDmChannel(ch); setDmResult(null); }} className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${dmChannel === ch ? 'bg-[var(--pctg-primary)] border-[var(--pctg-primary)] text-white' : 'border-slate-700 text-slate-400 hover:border-slate-500'}`}>{ch === 'messenger' ? 'Messenger' : 'WhatsApp'}</button>
            ))}
          </div>
        </div>
        <div className="space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            {dmChannel === 'messenger' && (
              <input value={dmRecipient} onChange={(e) => setDmRecipient(e.target.value)} placeholder="Recipient Messenger ID (PSID)…" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-300 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
            )}
            {dmChannel === 'whatsapp' && (
              <input value={dmRecipient} onChange={(e) => setDmRecipient(e.target.value)} placeholder="Recipient phone, e.g. 447700900123…" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-300 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
            )}
            {dmChannel === 'whatsapp' && dmTemplates.length > 0 && (
              <select value={dmTemplate} onChange={(e) => { setDmTemplate(e.target.value); if (e.target.value) setDmMessage(''); }} className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-[var(--pctg-primary)]">
                <option value="">Plain text message…</option>
                {dmTemplates.filter((t) => t.status === 'APPROVED').map((t) => <option key={t.name} value={t.name}>{t.name} ({t.language}) — approved template</option>)}
              </select>
            )}
          </div>
          <textarea value={dmMessage} onChange={(e) => setDmMessage(e.target.value)} placeholder={dmTemplate ? 'Template selected — body not needed for simple templates' : 'Message text…'} className="w-full h-24 bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)] resize-none" />
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={sendDm} disabled={dmSending || (!dmMessage.trim() && !dmTemplate)} className="px-4 py-2 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-lg text-sm font-medium flex items-center gap-2 disabled:opacity-50">
              {dmSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Send
            </button>
            {dmChannel === 'messenger' && (
              <button onClick={subscribeMessenger} className="text-xs px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-md">Enable incoming messages</button>
            )}
            {!status?.[dmChannel]?.configured && <span className="text-[11px] text-slate-500">{dmChannel === 'whatsapp' ? 'Configure WhatsApp above (needs API token + phone number ID).' : 'Connect Facebook above to enable Messenger.'}</span>}
          </div>
          {dmResult && (
            <div className={`text-xs rounded-lg p-2 border ${dmResult.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-rose-500/10 border-rose-500/30 text-rose-300'}`}>{dmResult.text}</div>
          )}
        </div>
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <PanelLabel>Performance — what worked</PanelLabel>
          <div className="flex gap-2">
            <a href="/api/social/export" className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5"><FileSpreadsheet className="w-3.5 h-3.5" /> Export pipeline CSV</a>
            <button onClick={refreshInsights} disabled={insights.status === 'running'} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50"><RefreshCw className={`w-3.5 h-3.5 ${insights.status === 'running' ? 'animate-spin' : ''}`} /> Refresh insights</button>
            <button onClick={analyzePerformance} disabled={!insights.posts.some((p) => p.insights)} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md flex items-center gap-1.5 disabled:opacity-50"><Sparkles className="w-3.5 h-3.5" /> Ask AI what worked</button>
          </div>
        </div>
        {!insights.fbConfigured && <p className="text-[11px] text-slate-500">Insights come from Facebook after you publish. Connect Facebook above or add your FB page token in Settings.</p>}
        {insights.error && <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2">{insights.error}</div>}
        {insights.posts.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-slate-500 text-left border-b border-slate-800">
                  <th className="py-2 pr-3 font-medium">When</th>
                  <th className="py-2 pr-3 font-medium">Platform</th>
                  <th className="py-2 pr-3 font-medium">Post</th>
                  <th className="py-2 pr-3 font-medium">Reach</th>
                  <th className="py-2 pr-3 font-medium">Engaged</th>
                </tr>
              </thead>
              <tbody>
                {insights.posts.slice().reverse().slice(0, 20).map((p) => (
                  <tr key={`${p.platform}-${p.id}`} className="border-b border-slate-800/50 align-top">
                    <td className="py-2 pr-3 text-slate-400 whitespace-nowrap">{new Date(p.date).toLocaleDateString()}</td>
                    <td className="py-2 pr-3 text-slate-300">{p.platform}</td>
                    <td className="py-2 pr-3 text-slate-400 max-w-xs truncate">{p.message}</td>
                    <td className="py-2 pr-3 text-slate-200">{p.insights?.post_impressions_unique ?? (p.insightsError ? '—' : '…')}</td>
                    <td className="py-2 pr-3 text-slate-200">{p.insights?.post_engaged_users ?? (p.insightsError ? '—' : '…')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {insights.analysis && (
          <div className="space-y-3 bg-slate-950 border border-slate-800 rounded-lg p-4">
            <p className="text-sm text-slate-200">{insights.analysis.summary}</p>
            <div>
              <span className="text-[11px] text-emerald-300 uppercase tracking-wider">Winners</span>
              <ul className="text-xs text-slate-300 list-disc ml-4 mt-1 space-y-1">{insights.analysis.winners.map((w, i) => <li key={i}>{w}</li>)}</ul>
            </div>
            <div>
              <span className="text-[11px] text-rose-300 uppercase tracking-wider">Losers</span>
              <ul className="text-xs text-slate-300 list-disc ml-4 mt-1 space-y-1">{insights.analysis.losers.map((l, i) => <li key={i}>{l}</li>)}</ul>
            </div>
            <div className="text-xs text-[#b6e0ff] bg-[var(--pctg-primary)]/10 border border-[var(--pctg-primary)]/30 rounded-lg p-3">
              <span className="font-medium">Next content: </span>{insights.analysis.recommendedNext}
              <div className="text-[#8ecbff] mt-1">{insights.analysis.hashtags}</div>
            </div>
          </div>
        )}
        {insights.status === 'done' && insights.posts.length === 0 && <p className="text-[11px] text-slate-500">No published posts tracked yet. Publish from the tab above and they'll appear here.</p>}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <PanelLabel>Lead finder — Facebook groups</PanelLabel>
          <a href="/leads/leads.csv" target="_blank" rel="noreferrer" className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Leads CSV</a>
        </div>
        <div className="flex gap-2">
          <input value={leadQ} onChange={(e) => setLeadQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && searchLeads()} placeholder="Keyword search is disabled by Facebook — use My groups instead…" className="flex-1 bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <button onClick={searchMyGroups} disabled={leadSearch.status === 'running'} className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 disabled:opacity-50 ${leadSearch.view === 'my-groups' ? 'bg-[var(--pctg-primary)] hover:bg-[#e0313f] text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'}`}>
            {leadSearch.status === 'running' && leadSearch.view === 'my-groups' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />} My groups
          </button>
          <button onClick={searchLeads} disabled={leadSearch.status === 'running' || !leadQ.trim()} className={`px-4 py-2 rounded-lg text-sm font-medium flex items-center gap-1.5 disabled:opacity-50 ${leadSearch.view === 'search' ? 'bg-[var(--pctg-primary)] hover:bg-[#e0313f] text-white' : 'bg-slate-800 hover:bg-slate-700 text-slate-200'}`}>
            {leadSearch.status === 'running' && leadSearch.view === 'search' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Search
          </button>
        </div>
        {leadSearch.error && (
          <div className="text-xs bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 break-all">
            <div className="text-rose-300">{leadSearch.error}</div>
            {leadSearch.connect && (
              <a href="/api/social/auth/facebook" className="mt-1.5 inline-block text-[11px] px-2.5 py-1 rounded-md bg-[var(--pctg-primary)] text-white hover:bg-[#0B6FD6]">Connect Facebook to start finding leads →</a>
            )}
          </div>
        )}
        {leadSearch.groups.length > 0 && (
          <div className="space-y-2">
            <span className="text-[11px] text-slate-500">Click a group to browse its recent posts and save leads.</span>
            {leadSearch.groups.map((g) => (
              <div key={g.id} className="flex items-center gap-3 bg-slate-950 border border-slate-800 rounded-lg p-3">
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-slate-200 truncate">{g.name}</div>
                  <div className="text-[11px] text-slate-500">{g.privacy || 'public'}{g.member_count ? ` · ${Number(g.member_count).toLocaleString()} members` : ''}</div>
                </div>
                <button onClick={() => openGroup(g.id, g.name)} className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><Search className="w-3 h-3" /> Posts</button>
              </div>
            ))}
          </div>
        )}
        {leadSearch.posts.length > 0 && (
          <div className="space-y-2">
            <span className="text-[11px] text-slate-500">Recent posts — save any that look like a lead.</span>
            {leadSearch.posts.map((p) => (
              <div key={p.id} className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                <div className="text-[11px] text-slate-500 mb-1">{p.from?.name || 'Unknown'} · {p.created_time ? new Date(p.created_time).toLocaleDateString() : ''}</div>
                <a href={p.permalink_url || undefined} target="_blank" rel="noreferrer" className="block text-xs text-slate-300 whitespace-pre-wrap line-clamp-3 hover:text-[var(--pctg-primary)]">{p.message || '(no text)'}</a>
                <div className="flex gap-2 mt-2">
                  <button onClick={() => saveLead(p)} disabled={leadStatus.status === 'running'} className="text-xs px-2 py-1 bg-emerald-600/20 text-emerald-300 rounded-md disabled:opacity-50">Save lead</button>
                  {p.permalink_url && <a href={p.permalink_url} target="_blank" rel="noreferrer" className="text-xs px-2 py-1 bg-slate-800 text-slate-300 rounded-md flex items-center gap-1"><ExternalLink className="w-3 h-3" /> Open</a>}
                </div>
              </div>
            ))}
            {leadStatus.status === 'done' && <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-2">Lead saved to the CSV.</div>}
            {leadStatus.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{leadStatus.error}</div>}
          </div>
        )}
        {leadSearch.status === 'done' && !leadSearch.error && leadSearch.groups.length === 0 && leadSearch.posts.length === 0 && (
          <div className="text-xs text-slate-500">
            {leadSearch.view === 'my-groups'
              ? 'No groups came back for this account yet. If you belong to PC groups, reconnect Facebook (Settings → Social) to refresh the token and grant group access, then hit "My groups" again.'
              : 'Open group search was shut down by Facebook in 2018, so keyword search can\u2019t find new groups. Use "My groups" to scan the groups you\u2019re already a member of.'}
          </div>
        )}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <PanelLabel>Lead sourcing — buyer-intent feeds</PanelLabel>
          <button onClick={runLeadSource} disabled={leadSource.status === 'running'} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md flex items-center gap-1.5 disabled:opacity-50">
            {leadSource.status === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Scan feeds for leads
          </button>
        </div>
        <p className="text-[11px] text-slate-500">Point RSS feeds at deal boards, marketplace feeds or forum activity. Items matching buyer-intent phrases (or your keywords) are auto-saved to the leads CSV. Feeds without keywords just use the buyer-intent scanner.</p>
        <div className="grid sm:grid-cols-[1fr_2fr_1fr_auto] gap-2">
          <input value={lfForm.name} onChange={(e) => setLfForm((f) => ({ ...f, name: e.target.value }))} placeholder="Feed name" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <input value={lfForm.url} onChange={(e) => setLfForm((f) => ({ ...f, url: e.target.value }))} placeholder="RSS / Atom feed URL" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs font-mono text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <input value={lfForm.keywords} onChange={(e) => setLfForm((f) => ({ ...f, keywords: e.target.value }))} placeholder="Keywords (comma separated, optional)" className="bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
          <button onClick={addLeadFeed} disabled={!lfForm.name.trim() || !lfForm.url.trim()} className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-md text-xs font-medium disabled:opacity-50">Add feed</button>
        </div>
        {lfMsg.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{lfMsg.text}</div>}
        {leadSource.status === 'done' && <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-2">{leadSource.text}</div>}
        {leadSource.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{leadSource.error}</div>}
        {leadFeeds.length > 0 && (
          <div className="space-y-1.5">
            {leadFeeds.map((f) => (
              <div key={f.id} className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs">
                <span className="text-slate-200 font-medium w-40 truncate">{f.name}</span>
                <span className="text-slate-500 truncate flex-1">{f.url}</span>
                <span className="text-slate-500 hidden sm:block">{f.keywords?.length ? `kw: ${f.keywords.join(', ')}` : 'auto-detect'}</span>
                <button onClick={() => removeLeadFeed(f.id)} className="text-slate-500 hover:text-rose-400"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>
        )}
        {leadSource.candidates?.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-[11px] text-slate-500">Matched items ({leadSource.candidates.length}) — saved to CSV marked ✓</span>
            {leadSource.candidates.slice(0, 10).map((c, i) => (
              <div key={i} className="flex items-center gap-2 text-xs bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5">
                <span className={`${c.saved ? 'text-emerald-400' : 'text-slate-400'}`}>{c.saved ? '✓' : '·'}</span>
                <a href={c.link} target="_blank" rel="noreferrer" className="text-slate-300 hover:text-[#e0313f] truncate flex-1">{c.title}</a>
                <span className="text-slate-500">{c.source}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <PanelLabel info="Keyword search engine run across RSS deal feeds, Reddit (official API), X recent search and your Facebook groups. Every match is scored (buyer intent + budget + parts + urgency), then gated to PC-relevant, UK/Eire-confirmable leads before it enters the CRM. RSS-only is the 'Scan feeds' button above.">Keyword search — all platforms</PanelLabel>
          <div className="flex gap-2">
            <button onClick={() => runKs(true)} disabled={ksRun.status === 'running'} className="text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md flex items-center gap-1.5 disabled:opacity-50">
              {ksRun.status === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />} Dry-run
            </button>
            <button onClick={() => runKs(false)} disabled={ksRun.status === 'running'} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md flex items-center gap-1.5 disabled:opacity-50">
              {ksRun.status === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Run keyword sweep
            </button>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-[11px] text-slate-500 uppercase tracking-wider">Buying-intent keywords (comma separated)</label>
            <textarea value={ksKeywords} onChange={(e) => setKsKeywords(e.target.value)} rows={4} placeholder="gaming pc, need a pc, budget build, first gaming pc…" className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
            <div className="flex items-center gap-2">
              <label className="text-[11px] text-slate-500">Min score</label>
              <input type="number" value={ksMinScore} onChange={(e) => setKsMinScore(Number(e.target.value))} min={0} max={100} className="w-20 bg-slate-950 border border-slate-800 rounded-md px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-[var(--pctg-primary)]" />
              <button onClick={saveKsConfig} className="ml-auto text-xs px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-md">Save search config</button>
            </div>
          </div>
          <div className="space-y-2">
            <div className="space-y-1.5">
              <label className="text-[11px] text-slate-500 uppercase tracking-wider">Reddit subreddits</label>
              <input value={ksSubs} onChange={(e) => setKsSubs(e.target.value)} placeholder="buildapc, buildapcsalesuk, pcgaming…" className="w-full bg-slate-950 border border-slate-800 rounded-md px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-[var(--pctg-primary)]" />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {['rss', 'reddit', 'x', 'facebook'].map((name) => (
                <label key={name} className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                  <input type="checkbox" checked={ksEn[name] !== false} onChange={(e) => setKsEn((prev) => ({ ...prev, [name]: e.target.checked }))} className="accent-[var(--pctg-primary)]" />
                  {name === 'x' ? 'X' : name === 'rss' ? 'RSS' : name.charAt(0).toUpperCase() + name.slice(1)}
                </label>
              ))}
            </div>
            <div className="text-[11px] text-slate-500 rounded-lg bg-slate-950 border border-slate-800 px-3 py-2">
              Webhook for browser lead monitors (OneStopSocial / SERPTide): <CopyBtn id="lead-search-webhook" text={`${typeof window !== 'undefined' ? window.location.origin : ''}/api/leads/webhook`} copiedId={copiedId} onCopy={copyText} />
            </div>
          </div>
        </div>

        {ksRun.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2">{ksRun.error}</div>}
        {ksRun.status === 'done' && <div className="text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg p-2">{ksRun.text}</div>}
        {ksRun.status === 'done' && ksRun.bySource.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {ksRun.bySource.map((s) => (
              <div key={s.name} className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-xs">
                <div className="text-slate-300 font-medium capitalize">{s.name}</div>
                <div className="text-slate-400">{s.candidates} match(es) / {s.scanned} scanned{s.error ? <span className="text-rose-400 block">{s.error}</span> : null}{!s.configured && s.candidates === 0 ? <span className="text-amber-400 block">{s.note || 'not connected'}</span> : null}</div>
              </div>
            ))}
          </div>
        )}
        {ksRun.status === 'done' && ksRun.matches.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-[11px] text-slate-500">Matched ({ksRun.matches.length})</span>
            {ksRun.matches.slice(0, 12).map((m, i) => (
              <div key={i} className="bg-slate-950 border border-slate-800 rounded-lg px-3 py-1.5 text-xs flex items-center gap-2">
                <span className="text-slate-500 capitalize w-16 shrink-0">{m.source}</span>
                <span className="text-[10px] bg-[var(--pctg-primary)]/20 text-[#ff6b78] px-2 py-0.5 rounded-full shrink-0">{m.score}</span>
                <a href={m.link} target="_blank" rel="noreferrer" className="text-slate-300 hover:text-[#e0313f] truncate flex-1">{m.title}</a>
                <span className="text-slate-400 hidden md:inline truncate whitespace-nowrap">{(m.hits || []).slice(0, 4).join(', ')}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <form onSubmit={prepareRedditReply} className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-3">
        <PanelLabel>Prepare a Reddit reply</PanelLabel>
        <p className="text-xs text-slate-400">Open Reddit yourself to find a current PC-buying question. Add the link and summarise the budget, location and what they need. Automated search requires Reddit's written commercial approval.</p>
        <label className="block text-xs text-slate-300">
          Reddit thread URL
          <input required type="url" value={redditDraft.url} onChange={(e) => setRedditDraft((draft) => ({ ...draft, url: e.target.value }))} className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-3 py-2" />
        </label>
        <label className="block text-xs text-slate-300">
          What is the buyer asking for?
          <textarea required maxLength={1200} rows={3} value={redditDraft.text} onChange={(e) => setRedditDraft((draft) => ({ ...draft, text: e.target.value }))} className="mt-1 w-full rounded-md border border-slate-800 bg-slate-950 px-3 py-2" />
        </label>
        <button type="submit" disabled={redditDraftStatus.busy} className="rounded-md bg-slate-800 px-3 py-2 text-xs disabled:opacity-50">
          {redditDraftStatus.busy ? 'Preparing…' : 'Prepare reply for review'}
        </button>
        {redditDraftStatus.message && <p role="status" className={redditDraftStatus.error ? 'text-xs text-rose-300' : 'text-xs text-emerald-300'}>{redditDraftStatus.message}</p>}
      </form>

      <div className="border border-slate-800 bg-slate-900/50 rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between">
          <PanelLabel>Saved leads &amp; AI outreach drafts</PanelLabel>
          <div className="flex items-center gap-2">
            <button onClick={() => setShowJunk((v) => !v)} className={`text-xs px-2.5 py-1.5 rounded-md flex items-center gap-1 ${showJunk ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-800 text-slate-400 hover:text-slate-200'}`}>
              <Trash2 className="w-3 h-3" /> Show junk
            </button>
            <div className="flex items-center gap-3">
              <a href="/api/leads/export" className="text-xs text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Export Leads</a>
              <a href="/leads/leads.csv" target="_blank" rel="noreferrer" className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Raw CSV</a>
            </div>
          </div>
        </div>
        <p className="text-[11px] text-slate-500">Every lead you save (group posts or feed scans) lands here. Generate an AI outreach message, then copy it or drop it into the publish box above. Leads that fail the PC-relevance quality gate at filing are marked <span className="text-amber-300/80">junk</span> — use "Mark junk" to remove false leads manually, or "Restore" to bring one back.</p>
        {savedLeads.length === 0 && <p className="text-[11px] text-slate-500">No leads saved yet — use the lead finder or feed scan above.</p>}
        <div className="space-y-2">
          {savedLeads.filter((lead) => showJunk || lead.status !== 'junk').slice(0, 15).map((lead) => {
            const d = drafts[lead.row];
            return (
              <div key={lead.row} className="bg-slate-950 border border-slate-800 rounded-lg p-3">
                <div className="flex items-center gap-2 flex-wrap text-[11px] text-slate-500">
                  {lead.url
                    ? <a href={lead.url} target="_blank" rel="noreferrer" className="text-slate-300 font-medium hover:text-[var(--pctg-primary)]">{lead.leadName || '(unknown)'}</a>
                    : <span className="text-slate-300 font-medium">{lead.leadName || '(unknown)'}</span>}
                  {lead.groupName && <span>· {lead.groupName}</span>}
                  <span>· {lead.date}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full ${lead.status === 'contacted' ? 'bg-sky-500/20 text-sky-300' : lead.status === 'junk' ? 'bg-amber-500/20 text-amber-300' : 'bg-slate-700 text-slate-300'}`}>{lead.status}</span>
                  {lead.url && <a href={lead.url} target="_blank" rel="noreferrer" className="text-[var(--pctg-primary)] hover:text-[#e0313f] flex items-center gap-1"><ExternalLink className="w-3 h-3" /> Post</a>}
                  {showJunk && lead.status !== 'junk' && <button onClick={() => setLeadJunk(lead, true)} className="text-[10px] px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 hover:bg-amber-500/20">Mark junk</button>}
                  {lead.status === 'junk' && <button onClick={() => setLeadJunk(lead, false)} className="text-[10px] px-2 py-0.5 rounded bg-emerald-600/10 text-emerald-300 hover:bg-emerald-600/20">Restore</button>}
                </div>
                {lead.messageSnippet && <p className="text-xs text-slate-400 mt-1 line-clamp-2">“{lead.messageSnippet}”</p>}
                <div className="mt-2 flex items-center gap-2 flex-wrap">
                  {lead.status !== 'junk' && (
                    <button onClick={() => draftLead(lead)} disabled={d?.status === 'running'} className="text-xs px-3 py-1.5 bg-[var(--pctg-primary)] hover:bg-[#e0313f] rounded-md flex items-center gap-1.5 disabled:opacity-50">
                      {d?.status === 'running' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Mail className="w-3.5 h-3.5" />} Draft outreach
                    </button>
                  )}
                  {lead.status === 'junk' && <span className="text-[10px] text-amber-300/70 italic">Junked by quality gate or manually — not drafted or followed up.</span>}
                  {d?.status === 'done' && (
                    <>
                      <button onClick={() => useDraft(d.message)} className="text-xs px-3 py-1.5 bg-emerald-600/20 text-emerald-300 rounded-md hover:bg-emerald-600/30">Use in post box</button>
                      <CopyBtn id={`lead-draft-${lead.row}`} text={d.message} copiedId={copiedId} onCopy={copyText} />
                    </>
                  )}
                </div>
                {d?.status === 'error' && <div className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg p-2 mt-2 break-all">{d.message}</div>}
                {d?.status === 'done' && (
                  <div className="mt-2 bg-slate-900 border border-slate-800 rounded-lg p-3">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] text-slate-500 uppercase tracking-wider">Outreach draft</span>
                    </div>
                    <p className="text-xs text-slate-300 whitespace-pre-wrap">{d.message}</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
