import { NextResponse } from 'next/server';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { CONFIG, hasGoogleService, applyRuntimeSettings } from '@/lib/config';
import { socialAuthStatus } from '@/lib/socialAuth';
import { requireAuth, hasValidSession, apiError } from '@/lib/apiUtils';

export const dynamic = 'force-dynamic';

function lanUrl() {
  try {
    const nets = os.networkInterfaces();
    for (const list of Object.values(nets)) {
      for (const it of list || []) {
        if (it.family === 'IPv4' && !it.internal) return `http://${it.address}:${process.env.PORT || 3000}`;
      }
    }
  } catch {}
  return null;
}

// Credential-derived values. Each of these leaks the first six characters of a
// live secret to anyone who can reach the endpoint. Masking a key and then
// handing the mask to the world is not masking, so these are blanked unless the
// caller has proved who they are. The studio panels already treat masked values
// as write-only (MailPanel deliberately starts the user field empty and only
// posts it if it was actually typed), so blanking them breaks nothing.
const CREDENTIAL_DERIVED = [
  'geminiApiKeyMasked',
  'trendsApiKeyMasked',
  'cloudApiKeyMasked',
  'photoroomApiKeyMasked',
  'fishApiKeyMasked',
  'fbPageTokenMasked',
  'instagramTokenMasked',
  'waTokenMasked',
  'waVerifyTokenMasked',
  'youtubeApiKeyMasked',
  'mailUserMasked',
  'lanUrl',
];

export async function GET(request) {
  const trusted = await hasValidSession(request);
  const payload = {
    ollamaUrl: CONFIG.ollamaUrl,
    ollamaModel: CONFIG.ollamaModel,
    llmProvider: CONFIG.llmProvider,
    geminiApiKeyMasked: CONFIG.geminiApiKey ? CONFIG.geminiApiKey.slice(0, 6) + '…' : '',
    geminiModel: CONFIG.geminiModel,
    trendsApiKeyMasked: CONFIG.trendsApiKey ? CONFIG.trendsApiKey.slice(0, 6) + '…' : '',
    trendsKeywords: CONFIG.trendsKeywords,
    trendsGeo: CONFIG.trendsGeo,
    comfyUrl: CONFIG.comfyUrl,
    imageCkpt: CONFIG.imageCkpt,
    videoCkpt: CONFIG.videoCkpt,
    audioCkpt: CONFIG.audioCkpt,
    pcBuilderUrl: CONFIG.pcBuilderUrl,
    pcBuilderFallbackUrl: CONFIG.pcBuilderFallbackUrl,
    photoroom: !!CONFIG.photoroomApiKey,
    cloud: !!CONFIG.cloudApiKey,
    cloudUrl: CONFIG.cloudUrl,
    cloudModel: CONFIG.cloudModel,
    cloudApiKeyMasked: CONFIG.cloudApiKey ? CONFIG.cloudApiKey.slice(0, 6) + '…' : '',
    photoroomApiKeyMasked: CONFIG.photoroomApiKey ? CONFIG.photoroomApiKey.slice(0, 6) + '…' : '',
    ttsProvider: CONFIG.ttsProvider,
    kokoroVoice: CONFIG.kokoroVoice,
    language: CONFIG.language,
    fish: !!CONFIG.fishApiKey,
    fishApiKeyMasked: CONFIG.fishApiKey ? CONFIG.fishApiKey.slice(0, 6) + '…' : '',
    fishVoice: CONFIG.fishVoice,
    fishModel: CONFIG.fishModel,
    fbPageId: CONFIG.fbPageId,
    fbPageTokenMasked: CONFIG.fbPageToken ? CONFIG.fbPageToken.slice(0, 6) + '…' : '',
    fbUserToken: !!CONFIG.fbUserToken,
    instagramAccountId: CONFIG.instagramAccountId,
    instagramTokenMasked: CONFIG.instagramToken ? CONFIG.instagramToken.slice(0, 6) + '…' : '',
    waTokenMasked: CONFIG.waToken ? CONFIG.waToken.slice(0, 6) + '…' : '',
    waVerifyTokenMasked: CONFIG.waVerifyToken ? CONFIG.waVerifyToken.slice(0, 6) + '…' : '',
    waPhoneNumberId: CONFIG.waPhoneNumberId,
    waPhoneNumber: CONFIG.waPhoneNumber,
    waBusinessAccountId: CONFIG.waBusinessAccountId,
    xToken: !!CONFIG.xToken,
    xUsername: CONFIG.xUsername,
    youtubeApiKeyMasked: CONFIG.youtubeApiKey ? CONFIG.youtubeApiKey.slice(0, 6) + '…' : '',
    youtubeChannelId: CONFIG.youtubeChannelId,
    linkedinToken: !!CONFIG.linkedinToken,
    linkedinAuthor: CONFIG.linkedinAuthor,
    google: hasGoogleService(),
    gscProperty: CONFIG.gscProperty,
    ga4PropertyId: CONFIG.ga4PropertyId,
    googleClientId: CONFIG.googleClientId,
    googleClientSecret: !!CONFIG.googleClientSecret,
    googleRedirectUri: CONFIG.googleRedirectUri,
    mailConfigured: !!CONFIG.mailImapHost && !!CONFIG.mailUser && !!CONFIG.mailPass && !!CONFIG.mailSmtpHost,
    mailImapHost: CONFIG.mailImapHost,
    mailImapPort: CONFIG.mailImapPort,
    mailSmtpHost: CONFIG.mailSmtpHost,
    mailSmtpPort: CONFIG.mailSmtpPort,
    mailUserMasked: CONFIG.mailUser ? CONFIG.mailUser.slice(0, 3) + '***' : '',
    mailPassSet: !!CONFIG.mailPass,
    mailFrom: CONFIG.mailFrom || CONFIG.mailUser,
    mailFromName: CONFIG.mailFromName,
    mailSecure: CONFIG.mailSecure,
    mailScanSinceDays: CONFIG.mailScanSinceDays,
    mailAutoReply: CONFIG.mailAutoReply,
    socialAuth: socialAuthStatus(),
    facebookAppId: CONFIG.facebookAppId || '',
    authEnabled: !!process.env.AUTH_PASSWORD,
    lanUrl: lanUrl(),
  };

  // Unauthenticated callers still get everything the studio needs to render and
  // to report its own security posture - only credential material is withheld.
  if (!trusted) for (const key of CREDENTIAL_DERIVED) payload[key] = '';

  return NextResponse.json(payload);
}

const ENV_KEYS = {
  ollamaModel: 'OLLAMA_MODEL',
  llmProvider: 'LLM_PROVIDER',
  geminiApiKey: 'GEMINI_API_KEY',
  geminiModel: 'GEMINI_MODEL',
  trendsApiKey: 'TRENDS_API_KEY',
  trendsKeywords: 'TRENDS_KEYWORDS',
  trendsGeo: 'TRENDS_GEO',
  imageCkpt: 'IMAGE_CHECKPOINT',
  videoCkpt: 'VIDEO_CHECKPOINT',
  audioCkpt: 'AUDIO_CHECKPOINT',
  cloudUrl: 'CLOUD_API_URL',
  cloudModel: 'CLOUD_MODEL',
  cloudApiKey: 'CLOUD_API_KEY',
  photoroomApiKey: 'PHOTOROOM_API_KEY',
  ttsProvider: 'TTS_PROVIDER',
  kokoroVoice: 'KOKORO_VOICE',
  language: 'LANGUAGE',
  fishApiKey: 'FISH_API_KEY',
  fishVoice: 'FISH_VOICE',
  fishModel: 'FISH_MODEL',
  fbPageId: 'FB_PAGE_ID',
  fbPageToken: 'FB_PAGE_TOKEN',
  fbUserToken: 'FB_USER_TOKEN',
  instagramAccountId: 'INSTAGRAM_ACCOUNT_ID',
  instagramToken: 'INSTAGRAM_TOKEN',
  waToken: 'WHATSAPP_API_TOKEN',
  waVerifyToken: 'WHATSAPP_VERIFY_TOKEN',
  waPhoneNumberId: 'WHATSAPP_PHONE_NUMBER_ID',
  waPhoneNumber: 'WHATSAPP_PHONE_NUMBER',
  waBusinessAccountId: 'WHATSAPP_BUSINESS_ACCOUNT_ID',
  xToken: 'X_API_TOKEN',
  xUsername: 'X_USERNAME',
  youtubeApiKey: 'YOUTUBE_API_KEY',
  youtubeChannelId: 'YOUTUBE_CHANNEL_ID',
  linkedinToken: 'LINKEDIN_API_TOKEN',
  linkedinAuthor: 'LINKEDIN_AUTHOR_URN',
  googleServiceJson: 'GOOGLE_SERVICE_JSON',
  gscProperty: 'GSC_PROPERTY',
  ga4PropertyId: 'GA4_PROPERTY_ID',
  googleClientId: 'GOOGLE_CLIENT_ID',
  googleClientSecret: 'GOOGLE_CLIENT_SECRET',
  facebookAppId: 'FB_APP_ID',
  facebookAppSecret: 'FB_APP_SECRET',
  xClientId: 'X_CLIENT_ID',
  xClientSecret: 'X_CLIENT_SECRET',
  linkedinClientId: 'LINKEDIN_CLIENT_ID',
  linkedinClientSecret: 'LINKEDIN_CLIENT_SECRET',
  redditClientId: 'REDDIT_CLIENT_ID',
  redditClientSecret: 'REDDIT_CLIENT_SECRET',
  redditRedirectUri: 'REDDIT_REDIRECT_URI',
  redditUserAgent: 'REDDIT_USER_AGENT',
  redditUsername: 'REDDIT_USERNAME',
  redditPassword: 'REDDIT_PASSWORD',
  authPassword: 'AUTH_PASSWORD',
  mailImapHost: 'MAIL_IMAP_HOST',
  mailImapPort: 'MAIL_IMAP_PORT',
  mailSmtpHost: 'MAIL_SMTP_HOST',
  mailSmtpPort: 'MAIL_SMTP_PORT',
  mailUser: 'MAIL_USER',
  mailPass: 'MAIL_PASS',
  mailFrom: 'MAIL_FROM',
  mailFromName: 'MAIL_FROM_NAME',
  mailSecure: 'MAIL_SECURE',
  mailScanSinceDays: 'MAIL_SCAN_SINCE_DAYS',
  mailAutoReply: 'MAIL_AUTOREPLY',
};

export async function POST(request) {
  const authErr = await requireAuth(request);
  if (authErr) return authErr;
  const body = await request.json().catch(() => ({}));
  const envPath = path.join(process.cwd(), '.env.local');
  let content = '';
  try {
    content = fs.readFileSync(envPath, 'utf8');
  } catch {}

  const lines = content.split(/\r?\n/);
  const applied = {};
  const envNames = new Set();
  for (const [key, envKey] of Object.entries(ENV_KEYS)) {
    const value = body[key];
    if (value === undefined || value === null) continue;
    const cleaned = String(value).trim();
    const entry = `${envKey}=${cleaned}`;
    const idx = lines.findIndex((l) => l.trim().startsWith(`${envKey}=`));
    if (idx >= 0) lines[idx] = entry;
    else lines.push(entry);
    applied[key] = cleaned;
    envNames.add(envKey);
  }

  // The deployed bundle is read-only on Vercel (EROFS), so this write throws.
  // Measured live: POST /api/config returned 500 with an empty body, which meant
  // the Studio's "set a password" control looked broken with no explanation - and
  // worse, any caller that ignored the status would assume the change was saved.
  // Never report ok:true for a write that did not happen; say what to do instead.
  try {
    fs.writeFileSync(envPath, lines.join('\n'));
  } catch (err) {
    const readOnly = /EROFS|EPERM|read-only|Read-only/i.test(String(err && (err.code || err.message)));
    return NextResponse.json(
      {
        ok: false,
        error: readOnly
          ? 'This deployment cannot write environment files at runtime (read-only bundle). Nothing was saved.'
          : `Could not write ${envPath}: ${err && (err.code || err.message)}`,
        runtimeWritable: !readOnly,
        setTheseEnvVars: [...envNames].sort(),
        instructions: readOnly
          ? 'Set these as environment variables in the hosting provider (e.g. Vercel) and redeploy. Removing a variable reverts it.'
          : 'Check the process working directory and file permissions.',
      },
      { status: readOnly ? 501 : 500 },
    );
  }

  applyRuntimeSettings(applied);
  return NextResponse.json({ ok: true, runtimeWritable: true, applied: Object.keys(applied) });
}

