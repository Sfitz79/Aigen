import fs from 'node:fs';
import path from 'node:path';

const SETTINGS_FILE = path.join(process.cwd(), '.local', 'settings.json');

const RUNTIME = (() => {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) || {};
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
  ollamaModel: ['OLLAMA_MODEL', 'hermes3:8b'],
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
