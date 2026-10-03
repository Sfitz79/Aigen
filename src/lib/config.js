import fs from 'node:fs';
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

const env = (key, fallback) => process.env[key] || fallback;

const DEFAULTS = {
  primaryDomain: ['PRIMARY_DOMAIN', 'pctechguyonline.com'],
  domains: ['DOMAINS', 'pctechguyonline.com,pctechguyonline.co.uk,pcpitstop-cic.co.uk,pcpitstop-cic.com,pctechguy.co.uk,thepctechguy.co.uk,thepctechguy.com'],
  ollamaUrl: ['OLLAMA_URL', 'http://127.0.0.1:11434'],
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
  pcBuilderUrl: ['PC_BUILDER_URL', 'https://pctechguy.app'],
  pcBuilderFallbackUrl: ['PC_BUILDER_FALLBACK_URL', 'https://pctechguy.app'],
  builderGenieToken: ['BUILDER_GENIE_TOKEN', ''],
  pcBuilderProjectDir: ['PC_BUILDER_PROJECT_DIR', 'C:/Users/simon/WebstormProjects/pc-builder'],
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
  linkedinToken: ['LINKEDIN_API_TOKEN', ''],
  linkedinAuthor: ['LINKEDIN_AUTHOR_URN', ''],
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
  linkedinClientId: ['LINKEDIN_CLIENT_ID', ''],
  linkedinClientSecret: ['LINKEDIN_CLIENT_SECRET', ''],
  linkedinRedirectUri: ['LINKEDIN_REDIRECT_URI', 'http://localhost:3000/api/social/auth/linkedin/callback'],
  socialLoginEmails: ['SOCIAL_LOGIN_EMAILS', ''],
  socialLoginUserIds: ['SOCIAL_LOGIN_USER_IDS', ''],
  marketingDir: ['MARKETING_DIR', 'C:/Users/simon/WebstormProjects/aigen/marketing'],
  projectDirs: [
    'PROJECT_DIRS',
    'C:/Users/simon/WebstormProjects/pc-builder;C:/Users/simon/WebstormProjects/pctg-system optimizer;C:/Users/simon/WebstormProjects/untitled1;C:/Users/simon/WebstormProjects/crimsoncore-os-advert;C:/Users/simon/WebstormProjects/pcpitstop-system optimizer',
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

export const CONFIG = {};
for (const [key, [envKey, fallback]] of Object.entries(DEFAULTS)) {
  Object.defineProperty(CONFIG, key, {
    enumerable: true,
    get() {
      if (RUNTIME[key] !== undefined && RUNTIME[key] !== '') return RUNTIME[key];
      return process.env[envKey] || fallback;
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
