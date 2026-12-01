import fs from 'node:fs';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Resolve a writable data directory for this runtime.
 * - Local / dev / self-hosted: <cwd>/.local (as designed).
 * - Vercel serverless: process.cwd() (/var/task) is READ-ONLY, so use /tmp.
 * Every runtime state file (settings, social tokens, OAuth debug) must go
 * through this so the deployed copy can complete OAuth handshakes instead
 * of crashing with ENOENT mkdir '/var/task/.local'.
 *
 * AIGEN_DATA_DIR overrides everything, and exists so a test can exercise code
 * that performs ~90 writes without touching the real state. The full-workforce
 * seed writes 12 departments and 88 members; running that against the live
 * .local/org.json to "see what happens" is a destructive test on real data, and
 * a backup-and-restore wrapper is a weaker guarantee than simply not writing
 * there in the first place.
 */
export function dataDir() {
  if (process.env.AIGEN_DATA_DIR) return process.env.AIGEN_DATA_DIR;
  return process.env.VERCEL === '1' ? '/tmp/aigen-local' : path.join(process.cwd(), '.local');
}

export function dataFile(name) {
  return path.join(dataDir(), name);
}

/**
 * Resolve a directory for generated media (images, video, audio).
 *
 * These files are both WRITTEN and served, so the location has to be writable.
 * - Local / dev / self-hosted: <cwd>/public/generated (served at /generated/*).
 * - Vercel serverless: /var/task is READ-ONLY, so mkdir at import time threw
 *   `ENOENT: ... mkdir '/var/task/public/generated'` and crashed the whole
 *   module import chain (which is why /api/workforce 500'd). Use a writable
 *   /tmp dir there instead.
 *
 * Callers must use ensureDir() (not a bare mkdirSync at module scope) so that
 * merely importing a module never touches the filesystem.
 */
export function generatedDir() {
  return process.env.VERCEL === '1'
    ? path.join(dataDir(), 'generated')
    : path.join(process.cwd(), 'public', 'generated');
}

/**
 * mkdir -p that is safe to call at module scope and never throws.
 * Importing a module must not be able to crash a route on a read-only FS.
 */
export function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

const SETTINGS_FILE = dataFile('settings.json');

const RUNTIME = (() => {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8').replace(/^\uFEFF/, '')) || {};
  } catch {
    return {};
  }
})();

export function applyRuntimeSettings(patch) {
  if (!patch || typeof patch !== 'object') return;
  let changed = false;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === null) continue;
    const s = String(value).trim();
    if (RUNTIME[key] !== s) {
      RUNTIME[key] = s;
      changed = true;
    }
  }
  if (!changed) return;
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(RUNTIME, null, 2));
  } catch (err) {
    console.warn('Failed to persist runtime settings:', err?.message);
  }
}

/**
 * OWNER MODE: 'ai-ceo' | 'owner'.
 *
 * This was a DEAD SETTING until 2026-10-09. The onboarding screen in
 * components/studio/StudioShell.js offered "AI CEO mode" and "Owner mode", wrote the
 * choice to localStorage under `aigen-owner-mode`, and NOTHING EVER READ IT. Both
 * buttons were functionally identical - the only real effect was hiding the
 * onboarding card - so the Boss was offered a decision that changed nothing. And it
 * was browser-local, so there was no server state for anything to act on.
 *
 * It is now server-side, in settings.json, and it does something.
 *
 * WHAT CEO MODE ACTUALLY CHANGES - and, just as importantly, what it does not.
 *
 *   It DOES: the Genie is instructed to rank missed work and name the next actions
 *   rather than narrate a flat queue, and the owner brief is ordered by that ranking.
 *
 *   It does NOT relax the publish gate. `auto-campaign` - the ONE job in JOB_DEFS with
 *   needsBoss: true - stays gated in BOTH modes, and it is gated for a specific reason:
 *   the ComfyUI-generated images were poor quality, so the Boss attaches his own
 *   before anything goes out. Measured 2026-10-09: exactly one of the 23 workforce jobs
 *   carries needsBoss, and creator reposts, lead outreach, lead staging and job
 *   assignment are all already autonomous (needsBoss unset) and ran unattended at
 *   06:57-07:42 with no approval.
 *
 * So this flag is about PRESENTATION AND PRIORITISATION only. It cannot cause a post to
 * be published that would otherwise be held, and it never will: a mode switch that
 * silently widened autonomous publishing would be a far more dangerous control than
 * the one it replaced.
 */
export function ownerMode() {
  const raw = String(RUNTIME.ownerMode || '').trim().toLowerCase();
  return raw === 'owner' ? 'owner' : 'ai-ceo';
}

export function isCeoMode() {
  return ownerMode() === 'ai-ceo';
}

const env = (key, fallback) => process.env[key] || fallback;

const DEFAULTS = {
  primaryDomain: ['PRIMARY_DOMAIN', 'pctechguyonline.com'],
  domains: ['DOMAINS', 'pctechguyonline.com,pctechguyonline.co.uk,pcpitstop-cic.co.uk,pcpitstop-cic.com,pctechguy.co.uk,thepctechguy.co.uk,thepctechguy.com'],
  /**
   * Where Ollama and ComfyUI actually live, from the SERVER's point of view.
   *
   * MEASURED 2026-10-06, from inside the aigen_app container:
   *
   *   http://127.0.0.1:11434/api/tags                -> fetch failed
   *   http://127.0.0.1:8188/system_stats             -> fetch failed
   *   http://host.docker.internal:11434/api/tags      -> 200 application/json
   *   http://host.docker.internal:8188/system_stats   -> 200 application/json
   *
   * Both services run on the HOST, and both were verified alive from the host too
   * (127.0.0.1:8188 -> 200, 127.0.0.1:11434 -> 200). Inside the container,
   * 127.0.0.1 is the container's own loopback, where nothing is listening - so
   * `host.docker.internal` is the only correct default when running in Docker.
   *
   * A LOCAL `npm run dev` on the host has no such indirection and DOES need
   * 127.0.0.1. Picking the wrong one makes every LLM call fail with a bare
   * "fetch failed" that looks exactly like Ollama being down. So the default is
   * chosen at runtime by detecting the container rather than hardcoding one, and
   * an explicit OLLAMA_URL / COMFYUI_URL always wins.
   */
  ollamaUrl: ['OLLAMA_URL', null], // resolved by serviceUrl() below
  comfyUrl: ['COMFYUI_URL', null],   // resolved by serviceUrl() below
  /**
   * Bearer token for the Cloudflare-tunnel Ollama proxy.
   *
   * The tunnel (2f605490-...cfargotunnel.com) does NOT publish raw port 11434,
   * which has no authentication at all. It points at a local token proxy on 11435
   * (scripts/ollama-tunnel-proxy.cjs) that fails closed and forwards only when the
   * bearer token matches. Verified live 2026-10-02:
   *   no token   -> HTTP 401
   *   wrong token-> HTTP 401
   *   correct    -> HTTP 200, all 11 models listed
   *
   * So any request to a remote OLLAMA_URL must carry this header, or every call
   * fails with a bare 401 that looks like an outage. Empty locally: a loopback
   * Ollama needs no token and must NOT receive one.
   */
  ollamaTunnelToken: ['OLLAMA_TUNNEL_TOKEN', ''],
  ollamaModel: ['OLLAMA_MODEL', 'qwen2.5:14b-instruct'],
  fallbackModel: ['OLLAMA_FALLBACK_MODEL', 'qwen2.5:14b-instruct'],
  fastModel: ['OLLAMA_FAST_MODEL', 'qwen2.5:14b-instruct'],
  /**
   * Pinned to 14b on purpose.
   *
   * The Boss's RTX 5060 Ti has 16 GB VRAM. qwen2.5:72b-instruct-q4_K_M is 44.2 GB
   * and qwen3.6:latest is 22.3 GB - both exceed VRAM and would spill to system
   * RAM and run unusably slowly. gemma4 (8.9 GB) is the fallback. A 72b default
   * would look correctly configured while performing terribly.
   */
  reasoningModel: ['OLLAMA_REASONING_MODEL', 'gemma4:latest'],
  llmProvider: ['LLM_PROVIDER', 'ollama'],
  geminiApiKey: ['GEMINI_API_KEY', ''],
  geminiModel: ['GEMINI_MODEL', 'gemini-3.6-flash'],
  /**
   * OpenAI (ChatGPT) citation-probe lane. citationMonitor.js reads these three
   * keys; without them CONFIG.openaiApiKey is undefined and the lane is
   * permanently inactive. Base URL is overridable for OpenAI-compatible hosts.
   */
  openaiApiKey: ['OPENAI_API_KEY', ''],
  openaiBaseUrl: ['OPENAI_BASE_URL', 'https://api.openai.com/v1'],
  openaiModel: ['OPENAI_MODEL', 'gpt-4o-mini'],
  trendsKeywords: ['TRENDS_KEYWORDS', 'gaming pc,custom gaming pc,rtx 5060 ti,budget gaming pc,pc building'],
  trendsGeo: ['TRENDS_GEO', 'GB'],
  trendsApiKey: ['TRENDS_API_KEY', ''],
  comfyUrl: ['COMFYUI_URL', 'http://127.0.0.1:8188'],
  imageCkpt: ['IMAGE_CHECKPOINT', 'RealVisXL_V5.0_fp16.safetensors'],
  videoCkpt: ['VIDEO_CHECKPOINT', 'wan2.1_t2v_1.3B_bf16.safetensors'],
  videoVae: ['VIDEO_VAE', 'wan_2.1_vae.safetensors'],
  audioCkpt: ['AUDIO_CHECKPOINT', 'ace_step_v1_3.5b.safetensors'],
  cloudUrl: ['CLOUD_API_URL', ''],
  cloudApiKey: ['CLOUD_API_KEY', ''],
  cloudModel: ['CLOUD_MODEL', 'gpt-4o-mini'],
  // Vercel AI Gateway: OpenAI-compatible, reachable from a Function (probed
  // live 2026-09-30 - HTTP 401 "Missing Authorization header" proves DNS/TLS
  // routing work). OIDC does NOT auto-attach in this project, so a key is
  // required. This is the only production-reachable fallback for Gemini quota.
  aiGatewayUrl: ['AI_GATEWAY_URL', 'https://ai-gateway.vercel.sh/v1/chat/completions'],
  aiGatewayKey: ['AI_GATEWAY_API_KEY', ''],
  aiGatewayModel: ['AI_GATEWAY_MODEL', 'openai/gpt-4o-mini'],
  photoroomApiKey: ['PHOTOROOM_API_KEY', ''],
  ttsProvider: ['TTS_PROVIDER', 'kokoro'],
  kokoroVoice: ['KOKORO_VOICE', 'bm_daniel'],
  language: ['LANGUAGE', 'en-GB'],
  fishApiKey: ['FISH_API_KEY', ''],
  fishVoice: ['FISH_VOICE', ''],
  fishModel: ['FISH_MODEL', 's2-pro'],
  pcBuilderUrl: ['PC_BUILDER_URL', 'https://pctechguy.app/builder'],
  pcBuilderFallbackUrl: ['PC_BUILDER_FALLBACK_URL', 'https://pctechguy.app/builder'],
  builderGenieToken: ['BUILDER_GENIE_TOKEN', ''],
  pcBuilderProjectDir: ['PC_BUILDER_PROJECT_DIR', 'C:/Users/simon/OneDrive/PCTECHGUY/pc-builder'],
  comfyModelsDir: ['COMFY_MODELS_DIR', 'F:/ComfyUI_windows_portable/ComfyUI/models'],
  fbPageId: ['FB_PAGE_ID', ''],
  fbPageToken: ['FB_PAGE_TOKEN', ''],
  fbPageName: ['FB_PAGE_NAME', ''],
  fbUserToken: ['FB_USER_TOKEN', ''],
  fbUserTokenExpiresAt: ['FB_USER_TOKEN_EXPIRES_AT', ''],
  fbLastRefreshAt: ['FB_LAST_REFRESH_AT', ''],
  instagramAccountId: ['INSTAGRAM_ACCOUNT_ID', ''],
  instagramToken: ['INSTAGRAM_TOKEN', ''],
  waToken: ['WHATSAPP_API_TOKEN', ''],
  waVerifyToken: ['WHATSAPP_VERIFY_TOKEN', ''],
  waPhoneNumberId: ['WHATSAPP_PHONE_NUMBER_ID', ''],
  waPhoneNumber: ['WHATSAPP_PHONE_NUMBER', ''],
  waBusinessAccountId: ['WHATSAPP_BUSINESS_ACCOUNT_ID', ''],
  xToken: ['X_API_TOKEN', ''],
  xUsername: ['X_USERNAME', ''],
  youtubeApiKey: ['YOUTUBE_API_KEY', ''],
  youtubeChannelId: ['YOUTUBE_CHANNEL_ID', ''],
  googleServiceJson: ['GOOGLE_SERVICE_JSON', 'null'],
  gscProperty: ['GSC_PROPERTY', ''],
  ga4PropertyId: ['GA4_PROPERTY_ID', ''],
  googleClientId: ['GOOGLE_CLIENT_ID', ''],
  googleClientSecret: ['GOOGLE_CLIENT_SECRET', ''],
  googleRedirectUri: ['GOOGLE_REDIRECT_URI', 'http://localhost:3000/api/google/callback'],
  pagespeedUrl: ['PAGESPEED_URL', 'https://pctechguyonline.com'],
  pagespeedApiKey: ['PAGESPEED_API_KEY', ''],
  facebookAppId: ['FB_APP_ID', ''],
  facebookAppSecret: ['FB_APP_SECRET', ''],
  facebookRedirectUri: ['FB_REDIRECT_URI', 'http://localhost:3000/api/social/auth/facebook/callback'],
  xClientId: ['X_CLIENT_ID', ''],
  xClientSecret: ['X_CLIENT_SECRET', ''],
  xRedirectUri: ['X_REDIRECT_URI', 'http://localhost:3000/api/social/auth/x/callback'],
  // Long-lived OAuth tokens supplied out-of-band. The store file is the normal
  // source of truth, but dataFile() resolves to ephemeral /tmp on Vercel, so a
  // cold restart loses it. These let the X lane recover a token without the Boss
  // having to re-authorise by hand.
  xAccessToken: ['X_ACCESS_TOKEN', ''],
  xRefreshToken: ['X_REFRESH_TOKEN', ''],
  socialLoginEmails: ['SOCIAL_LOGIN_EMAILS', ''],
  socialLoginUserIds: ['SOCIAL_LOGIN_USER_IDS', ''],
  marketingDir: ['MARKETING_DIR', 'C:/Users/simon/OneDrive/PCTECHGUY/aigen/marketing'],
  projectDirs: [
    'PROJECT_DIRS',
    'C:/Users/simon/OneDrive/PCTECHGUY/pc-builder;C:/Users/simon/OneDrive/PCTECHGUY/pctg-system optimizer;C:/Users/simon/OneDrive/PCTECHGUY/untitled1;C:/Users/simon/OneDrive/PCTECHGUY/crimsoncore-os-advert;C:/Users/simon/OneDrive/PCTECHGUY/pcpitstop-system optimizer',
  ],
  pcpitstopUrl: ['PCPITSTOP_URL', ''],
  pcpitstopDir: ['PCPITSTOP_DIR', ''],
  pcpitstopAutoApply: ['PCPITSTOP_AUTO_APPLY', 'low'],
  productEngineAutoApply: ['PCTG_ENGINEER_AUTO_APPLY', 'medium'],
  pcpitstopIntervalMinutes: ['PCPITSTOP_INTERVAL_MINUTES', '60'],
  modelIntelRefreshHours: ['MODEL_INTEL_REFRESH_HOURS', '12'],
  appReviewHours: ['APP_REVIEW_HOURS', '24'],
  selfImproveIntervalMinutes: ['SELF_IMPROVE_INTERVAL_MINUTES', '60'],
  webResearchHours: ['WEB_RESEARCH_HOURS', '24'],
  webResearchTopics: ['WEB_RESEARCH_TOPICS', ''],
  tiktokPageId: ['TIKTOK_PAGE_ID', ''],
  tiktokToken: ['TIKTOK_TOKEN', ''],
  amazonApiKey: ['AMAZON_PA_API_KEY', ''],
  amazonApiSecret: ['AMAZON_PA_API_SECRET', ''],
  amazonTag: ['AMAZON_PA_TAG', ''],
  byparrUrl: ['BYPARR_URL', 'http://localhost:8191/v1'],
  // Supplier price-feed automation. Deny by default: only senders listed here
  // can trigger a file replacement, and the filename must still match the
  // supplier rule below. "westcoat" is kept because that typo appears in real
  // sender names for Westcoast.
  priceFeedFolder: ['PRICE_FEED_FOLDER', 'C:/Users/simon/OneDrive/PCTECHGUY/pc-builder/Price Feeds'],
  priceFeedSenders: ['PRICE_FEED_SENDERS', 'fivetech,westcoast,westcoat,caseking'],
  priceFeedLinkDomains: ['PRICE_FEED_LINK_DOMAINS', ''],
  priceFeedMaxBytes: ['PRICE_FEED_MAX_BYTES', '104857600'],
  priceFeedScanDays: ['PRICE_FEED_SCAN_DAYS', '2'],
  pcBuilderPhp: ['PC_BUILDER_PHP', 'php'],
  pcBuilderArtisanEnv: ['PC_BUILDER_ARTISAN_ENV', 'production.neon'],
  retailerRefreshHour: ['RETAILER_REFRESH_HOUR', '21'],
  retailerRefreshTimezone: ['RETAILER_REFRESH_TZ', 'Europe/London'],
  pexelsApiKey: ['PEXELS_API_KEY', ''],
  pixabayApiKey: ['PIXABAY_API_KEY', ''],
  bgmVolume: ['BGM_VOLUME', '0.15'],
  defaultVideoWidth: ['VIDEO_WIDTH', '1920'],
  defaultVideoHeight: ['VIDEO_HEIGHT', '1080'],
  uploadPostApiKey: ['UPLOAD_POST_API_KEY', ''],
  uploadPostPlatforms: ['UPLOAD_POST_PLATFORMS', 'tiktok,youtube,instagram'],
  approvedMediaDir: ['APPROVED_MEDIA_DIR', 'public/media/approved'],
  redditClientId: ['REDDIT_CLIENT_ID', ''],
  redditClientSecret: ['REDDIT_CLIENT_SECRET', ''],
  redditUsername: ['REDDIT_USERNAME', ''],
  redditPassword: ['REDDIT_PASSWORD', ''],
  redditUserAgent: ['REDDIT_USER_AGENT', 'aigen-studio/1.0 by pctechguyonline (info@pctechguyonline.com)'],
  redditRedirectUri: ['REDDIT_REDIRECT_URI', 'http://localhost:3000/api/social/auth/reddit/callback'],
  redditAutoReply: ['REDDIT_AUTO_REPLY', 'off'],
  tiktokClientKey: ['TIKTOK_CLIENT_KEY', ''],
  tiktokClientSecret: ['TIKTOK_CLIENT_SECRET', ''],
  tiktokRedirectUri: ['TIKTOK_REDIRECT_URI', 'https://localhost:3000/api/social/auth/tiktok/callback'],
  tiktokAccessToken: ['TIKTOK_ACCESS_TOKEN', ''],
  tiktokRefreshToken: ['TIKTOK_REFRESH_TOKEN', ''],
  threadsAppId: ['THREADS_APP_ID', ''],
  threadsAppSecret: ['THREADS_APP_SECRET', ''],
  threadsRedirectUri: ['THREADS_REDIRECT_URI', 'http://localhost:3000/api/social/auth/threads/callback'],
  threadsAccessToken: ['THREADS_ACCESS_TOKEN', ''],
  // LinkedIn (Boss: back in, 2026-10-27). Credits are in .env.local; Connect
  // still needs a member authorisation so there may be no token at first boot.
  linkedinClientId: ['LINKEDIN_CLIENT_ID', ''],
  linkedinClientSecret: ['LINKEDIN_CLIENT_SECRET', ''],
  linkedinRedirectUri: ['LINKEDIN_REDIRECT_URI', 'http://localhost:3000/api/social/auth/linkedin/callback'],
  linkedinAuthorUrn: ['LINKEDIN_AUTHOR_URN', ''],
  publicBaseUrl: ['PUBLIC_BASE_URL', ''],
  autoPilotTickMinutes: ['AUTO_PILOT_TICK_MINUTES', '2'],
  autoCampaignIntervalHours: ['AUTO_CAMPAIGN_INTERVAL_HOURS', '24'],
  autoPublishEnabled: ['AUTO_PUBLISH_ENABLED', '1'],
  autoPublishCooldownHours: ['AUTO_PUBLISH_COOLDOWN_HOURS', '6'],
  contentWindowStart: ['CONTENT_WINDOW_START_HOUR', '0'],
  contentWindowEnd: ['CONTENT_WINDOW_END_HOUR', '6'],
  postSlotMorning: ['POST_SLOT_MORNING', '7'],
  postSlotEvening: ['POST_SLOT_EVENING', '15'],
  creatorRepostEnabled: ['CREATOR_REPOST_ENABLED', '1'],
  qualityGate: ['QUALITY_GATE', '1'],
  activepiecesWebhookUrl: ['ACTIVEPIECES_WEBHOOK_URL', ''],
  activepiecesApiKey: ['ACTIVEPIECES_API_KEY', ''],
  listmonkUrl: ['LISTMONK_URL', 'http://127.0.0.1:9000'],
  listmonkApiToken: ['LISTMONK_API_TOKEN', ''],
  listmonkListId: ['LISTMONK_LIST_ID', ''],
  mixpostUrl: ['MIXPOST_URL', 'http://127.0.0.1:8082'],
  mixpostApiToken: ['MIXPOST_API_TOKEN', ''],
  matomoUrl: ['MATOMO_URL', 'http://127.0.0.1:8080'],
  matomoApiToken: ['MATOMO_API_TOKEN', ''],
  matomoSiteId: ['MATOMO_SITE_ID', ''],
  mailImapHost: ['MAIL_IMAP_HOST', ''],
  mailImapPort: ['MAIL_IMAP_PORT', '993'],
  mailSmtpHost: ['MAIL_SMTP_HOST', ''],
  mailSmtpPort: ['MAIL_SMTP_PORT', '587'],
  mailUser: ['MAIL_USER', ''],
  mailPass: ['MAIL_PASS', ''],
  mailFrom: ['MAIL_FROM', ''],
  mailFromName: ['MAIL_FROM_NAME', 'PCTechGuy Online'],
  mailSecure: ['MAIL_SECURE', ''],
  mailScanSinceDays: ['MAIL_SCAN_SINCE_DAYS', '7'],
  mailAutoReply: ['MAIL_AUTOREPLY', '0'],
};

/**
 * Are we running inside a container rather than directly on the host?
 *
 * Ollama and ComfyUI run on the HOST. Inside Docker, 127.0.0.1 is the container's
 * own loopback where nothing listens, so those services are only reachable at
 * host.docker.internal. Measured 2026-10-06 from inside aigen_app:
 *
 *   127.0.0.1:8188/system_stats           -> fetch failed
 *   host.docker.internal:8188/system_stats -> 200 application/json
 *
 * Conversely a local `npm run dev` on the host has no such indirection and MUST
 * use 127.0.0.1 - host.docker.internal does not resolve there. Getting this
 * backwards makes every LLM and image call fail with a bare "fetch failed" that
 * is indistinguishable from the service being down.
 *
 * Detected rather than configured, so it is right in both environments without
 * anyone editing env vars. An explicit OLLAMA_URL / COMFYUI_URL always wins.
 */
let _inContainer;
function inContainer() {
  if (_inContainer !== undefined) return _inContainer;
  _inContainer = Boolean(
    process.env.CONTAINER
    || process.env.RUNNING_IN_CONTAINER
    || process.env.DOCKER_CONTAINER
    || existsSync('/.dockerenv')
    || (() => {
      try { return readFileSync('/proc/1/cgroup', 'utf8').includes('docker'); } catch { return false; }
    })()
  );
  return _inContainer;
}

/** Resolve a local-service URL: explicit config wins, else container-aware default. */
export function serviceUrl(envKey, port, override) {
  const explicit = override || process.env[envKey];
  if (explicit) return String(explicit).replace(/\/+$/, '');
  const host = inContainer() ? 'host.docker.internal' : '127.0.0.1';
  return `http://${host}:${port}`;
}

export const CONFIG = {};
for (const [key, [envKey, fallback]] of Object.entries(DEFAULTS)) {
  Object.defineProperty(CONFIG, key, {
    enumerable: true,
    get() {
      if (RUNTIME[key] !== undefined && RUNTIME[key] !== '') return RUNTIME[key];
      const raw = process.env[envKey] || fallback;
      // These two are null in DEFAULTS on purpose - the default depends on
      // whether we are containerised, so it cannot be a constant.
      if (raw === null || raw === undefined) {
        if (key === 'ollamaUrl') return serviceUrl('OLLAMA_URL', 11434);
        if (key === 'comfyUrl') return serviceUrl('COMFYUI_URL', 8188);
      }
      return raw;
    },
  });
}

export function getDomains() {
  return String(CONFIG.domains || CONFIG.primaryDomain || 'pctechguyonline.com')
    .split(',')
    .map((d) => d.trim())
    .filter(Boolean);
}

export function getPrimaryDomain() {
  return CONFIG.primaryDomain || 'pctechguyonline.com';
}

const REQUIRED_ON_STARTUP = ['ollamaUrl', 'comfyUrl'];

export function validateConfig() {
  const warnings = [];
  for (const key of REQUIRED_ON_STARTUP) {
    const val = CONFIG[key];
    if (!val) warnings.push(`CONFIG: ${key} is not set — related features may fail.`);
  }
  if (warnings.length) console.warn('[aigen] Config warnings:\n  ' + warnings.join('\n  '));
  return warnings;
}

export function getGoogleService() {
  let json;
  try {
    json = JSON.parse(CONFIG.googleServiceJson);
  } catch {
    throw new Error('No valid Google service-account JSON configured (Settings → SEO).');
  }
  if (!json || typeof json !== 'object') {
    throw new Error('No valid Google service-account JSON configured (Settings → SEO).');
  }
  if (!json.client_email || !json.private_key) {
    throw new Error('Google service-account JSON is missing client_email or private_key.');
  }
  return json;
}

export function hasGoogleService() {
  try {
    return !!getGoogleService();
  } catch {
    return false;
  }
}
