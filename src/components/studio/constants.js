'use client';

export const KOKORO_VOICES = [
  { id: 'bf_emma', label: 'Emma (British · female)' },
  { id: 'bf_isabella', label: 'Isabella (British · female)' },
  { id: 'bf_lily', label: 'Lily (British · female)' },
  { id: 'bf_alice', label: 'Alice (British · female)' },
  { id: 'bm_george', label: 'George (British · male)' },
  { id: 'bm_daniel', label: 'Jarvis (British · male)' },
  { id: 'bm_fable', label: 'Fable (British · male)' },
  { id: 'bm_lewis', label: 'Lewis (British · male)' },
  { id: 'af_heart', label: 'Heart (American · female)' },
  { id: 'af_bella', label: 'Bella (American · female)' },
  { id: 'af_nicole', label: 'Nicole (American · female)' },
  { id: 'af_sarah', label: 'Sarah (American · female)' },
  { id: 'af_sky', label: 'Sky (American · female)' },
  { id: 'af_river', label: 'River (American · female)' },
  { id: 'af_nova', label: 'Nova (American · female)' },
  { id: 'am_michael', label: 'Michael (American · male)' },
  { id: 'am_adam', label: 'Adam (American · male)' },
  { id: 'am_eric', label: 'Eric (American · male)' },
  { id: 'am_liam', label: 'Liam (American · male)' },
  { id: 'am_fenrir', label: 'Fenrir (American · male)' },
];

export const TABS = [
  { id: 'genie', name: 'Marketing Master', icon: 'MessageCircle', desc: 'Chat with your expert-level Senior Product & Marketing Manager.' },
  { id: 'home', name: 'Home', icon: 'Home', desc: 'What needs your attention right now, plus the quick campaign flow.' },
  { id: 'hub', name: 'Hub', icon: 'LayoutDashboard', desc: 'One-glance dashboard: traffic, what\'s hot, upcoming posts and what the brand brain knows.' },
  { id: 'market', name: 'Market Pulse', icon: 'Activity', desc: 'Live PC market signals from deal boards + builder communities, turned into a weekly brief.' },
  { id: 'brain', name: 'Brand Brain', icon: 'Brain', desc: 'Learn from your past website / Facebook / Instagram posts and distil your brand voice.' },
  { id: 'advert', name: 'Master Video Maker', icon: 'Megaphone', desc: 'Script → AI video → music → voiceover → final MP4. Resolution, FPS, duration and file-size controls. Attach a reference image for image-to-video.' },
  { id: 'marketing', name: 'Marketing Suite', icon: 'FileText', desc: 'Ads, social posts, blogs, SEO packs and product copy — tuned for pctechguyonline.com.' },
  { id: 'build', name: 'Build Studio', icon: 'Cpu', desc: 'Embedded PC builder. Import builds, make accurate mockups, export CSV, market them.' },
  { id: 'shopify', name: 'Shopify', icon: 'Boxes', desc: 'Review the connected Shopify catalogue and create unpublished product drafts from verified PC builds.' },
  { id: 'poster', name: 'Poster Creator', icon: 'Wand2', desc: 'AI image + headline overlay for ads and social posts.' },
  { id: 'image', name: 'Image Studio', icon: 'Image', desc: 'Product images via Grok Imagine (measured best, ~15s), with local Flux or SDXL checkpoints as fallbacks.' },
  { id: 'editImage', name: 'Image Editor', icon: 'Scissors', desc: 'Remove backgrounds, replace scenes, or generate new backgrounds for product photos using AI.' },
  { id: 'video', name: 'Video Studio', icon: 'Video', desc: 'Generate short video clips (Wan 2.1) via a ComfyUI workflow.' },
  { id: 'audio', name: 'Audio Studio', icon: 'Music', desc: 'Text-to-speech narration (Kokoro / Fish), or music via ACE-Step.' },
  { id: 'custom', name: 'Custom Workflow', icon: 'Braces', desc: 'Paste any ComfyUI API-format workflow JSON and run it directly.' },
  { id: 'social', name: 'Social', icon: 'Share2', desc: 'Publish posts to Facebook, Instagram, X and Threads. Find leads in Facebook groups.' },
  { id: 'content', name: 'Content Hub', icon: 'Rss', desc: 'Grab the latest tech news from RSS feeds, have the local AI turn it into posts, then publish or schedule.' },
  { id: 'creators', name: 'Creator Reposts', icon: 'MonitorPlay', desc: 'Curate the latest from Linus Tech Tips, JayzTwoCents and GamerMeld — repost with credit and commentary.' },
  { id: 'trends', name: 'Trends', icon: 'TrendingUp', desc: 'AI-drafted reaction posts from the competitors you watch.' },
  { id: 'competitors', name: 'Competitors', icon: 'Users', desc: 'Stats, engagement and feeds for the competitors you watch.' },
  { id: 'seo', name: 'SEO & Analytics', icon: 'BarChart3', desc: 'Google Search Console + GA4: rankings, views, countries and demographics.' },
  { id: 'suppliers', name: 'Suppliers & Prices', icon: 'Truck', desc: 'Track suppliers and distributors, pull price feeds and compare pricing across them.' },
  { id: 'margin', name: 'Pricing & Margin', icon: 'PoundSterling', desc: 'Price a build, auto-match component costs from your price file, and get a ready-to-send quote.' },
  { id: 'landing', name: 'Landing Pages', icon: 'LayoutTemplate', desc: 'One-click campaign landing pages from a brief — headline, offers, bullets and HTML you can paste.' },
  { id: 'reviews', name: 'Reviews', icon: 'Star', desc: 'AI-drafted review requests, photo asks and check-ins to keep 5-star flow going after delivery.' },
  { id: 'alerts', name: 'Alerts & Calendar', icon: 'CalendarDays', desc: 'Scan market + competitor feeds for launches, restocks and deals.' },
  { id: 'mail', name: 'Mail', icon: 'Mail', desc: 'Connect a mailbox, scan buyer-intent emails, auto-reply and send from your business inbox.' },
  { id: 'crm', name: 'CRM & Leads', icon: 'Users', desc: 'Track leads, follow-ups, quotations and customer sales pipeline in one place.' },
  { id: 'business', name: 'Business Ops', icon: 'Briefcase', desc: 'Forecast cashflow, model margin, compare funding paths and turn growth into an action plan.' },
  { id: 'ops', name: 'Ops Center', icon: 'LayoutGrid', desc: 'Campaign ops, funnel execution, AI advisor, local SEO, and support desk insights in one operating overview.' },
  { id: 'agents', name: 'Agents', icon: 'Boxes', desc: 'Create, edit, delete and run reusable prompt agents for social content and workflows.' },
  { id: 'models', name: 'Models', icon: 'Boxes', desc: 'See what is installed locally and install new models.' },
  { id: 'workforce', name: 'Workforce', icon: 'Server', desc: 'Autopilot status: what the Genie and its agents are working on right now, system usage, and machine mode (gaming / active / idle).' },
  { id: 'org', name: 'Organisation', icon: 'GitBranch', desc: 'Your company hierarchy: departments, heads, managers, workers and delegated tasks. Hire, delegate, review and hold the team accountable.' },
  { id: 'owner', name: 'Owner Portal', icon: 'Crown', desc: 'Daily briefs, adverts created + launched, leads + responses, app health, AI Builder systems + CSV, counters, B2B and finance at a glance.' },
  { id: 'leads', name: 'Leads', icon: 'Users', desc: 'Every UK buying-intent lead, categorised by business, filed and ready to chase.' },
  { id: 'workflows', name: 'Workflows', icon: 'Workflow', desc: 'Autopilot workflows: what the machine ran, what is next and when.' },
  { id: 'bots', name: 'Bots', icon: 'Bot', desc: 'The autonomous agents ingesting leads and running the operation.' },
  { id: 'logs', name: 'Logs', icon: 'ScrollText', desc: 'Audit trail of every tick, job, task, counter and action the Genie took.' },
  { id: 'strategy', name: 'AiGen Strategy', icon: 'Brain', desc: 'Your AI CEO brain — the plan, the KPIs and the call it made.' },
  { id: 'finance', name: 'Finance', icon: 'PoundSterling', desc: 'CFO view — revenue, margins, funding paths and cashflow.' },
  { id: 'development', name: 'Development', icon: 'Cpu', desc: 'CTO view — organisation, build pipelines and product delivery.' },
  { id: 'automation', name: 'Automation', icon: 'Braces', desc: 'COO view — campaign ops, funnels and operating rhythm.' },
];

export const COMMAND_TABS = [
  { id: 'home', label: 'Dashboard', icon: 'Home' },
  { id: 'leads', label: 'Leads', icon: 'Users' },
  { id: 'workflows', label: 'Workflows', icon: 'Workflow' },
  { id: 'bots', label: 'Bots', icon: 'Bot' },
  { id: 'logs', label: 'Logs', icon: 'ScrollText' },
  { id: 'settings', label: 'Settings', icon: 'Settings', drawer: true },
];

export const EXECUTIVE_TABS = [
  { id: 'strategy', label: 'AiGen Strategy', sub: 'CEO', icon: 'Brain' },
  { id: 'finance', label: 'Finance', sub: 'CFO', icon: 'PoundSterling' },
  { id: 'competitors', label: 'Competitors', sub: 'CMO', icon: 'Users' },
  { id: 'seo', label: 'SEO & Analytics', sub: 'CMO', icon: 'BarChart3' },
  { id: 'development', label: 'Development', sub: 'CTO', icon: 'Cpu' },
  { id: 'automation', label: 'Automation', sub: 'COO', icon: 'Braces' },
];

export const TAB_GROUP_BY_ID = {
  genie: 'overview', home: 'overview', hub: 'overview', market: 'overview', brain: 'overview',
  advert: 'create', marketing: 'create', build: 'create', shopify: 'optimise', poster: 'create', image: 'create', editImage: 'create', video: 'create', audio: 'create', custom: 'create',
  social: 'publish', content: 'publish', creators: 'publish', trends: 'publish', competitors: 'publish',
  seo: 'optimise', suppliers: 'optimise', margin: 'optimise', landing: 'optimise', reviews: 'optimise',
  alerts: 'manage', mail: 'manage', crm: 'manage', business: 'manage', ops: 'manage', agents: 'manage', models: 'system', workforce: 'system', org: 'system', owner: 'overview',
  leads: 'command', workflows: 'command', bots: 'command', logs: 'command',
  strategy: 'command', finance: 'command', development: 'command', automation: 'command',
};

export const TAB_GROUPS = [
  { id: 'command', label: 'Command Center' },
  { id: 'overview', label: 'Overview' },
  { id: 'create', label: 'Create' },
  { id: 'publish', label: 'Publish & Grow' },
  { id: 'optimise', label: 'Optimise & Sell' },
  { id: 'manage', label: 'Plan & Manage' },
  { id: 'system', label: 'System' },
];

export const MARKET_KINDS = [
  { id: 'ad', label: 'Ad / campaign', desc: 'Paid ad copy for Meta, Google or your feed — headline, body, CTA.' },
  { id: 'social', label: 'Social post', desc: 'An on-brand post for Facebook, Instagram or X.' },
  { id: 'blog', label: 'Blog article', desc: 'Long-form article for SEO, buying guides and news.' },
  { id: 'product', label: 'Product description', desc: 'E-commerce listing copy for a build or component.' },
  { id: 'tagline', label: 'Tagline / slogan', desc: 'A short, punchy one-liner for branding.' },
  { id: 'script', label: 'Advert script + video prompt', desc: 'Voiceover script plus a ComfyUI video prompt for an advert.' },
  { id: 'seo', label: 'SEO pack (title, meta, schema)', desc: 'Title tag, meta description, keywords and JSON-LD schema.' },
];

export const IMAGE_SIZES = ['512x512', '768x768', '832x1216', '1024x1024', '1024x576', '1216x832'];

export const VIDEO_RESOLUTIONS = [
  { value: '832x480', label: '832×480', note: 'SD-ish, smallest file' },
  { value: '1024x576', label: '1024×576', note: 'Widescreen' },
  { value: '1280x720', label: '1280×720', note: 'HD widescreen' },
  { value: '720x1280', label: '720×1280', note: 'Portrait (phone)' },
  { value: '1080x1920', label: '1080×1920', note: 'Full HD portrait' },
  { value: '1920x1080', label: '1920×1080', note: 'Full HD landscape' },
];

export const VIDEO_FPS = [16, 24, 30, 60];

export const VIDEO_PRESETS = [
  { id: 'custom', label: 'Custom', res: VIDEO_RESOLUTIONS.map((r) => r.value), fps: VIDEO_FPS, maxSec: 10, maxMb: Infinity, note: 'Free choice — no platform limits applied.' },
  { id: 'facebook', label: 'Facebook', res: VIDEO_RESOLUTIONS.map((r) => r.value), fps: [16, 24, 30], defaultRes: '1280x720', defaultFps: 30, maxSec: 240, maxMb: 4000, note: 'FB accepts up to 240 min and 10 GB — 4 GB kept as safe cap.' },
  { id: 'instagram', label: 'Instagram', res: ['720x1280', '1080x1920'], fps: [24, 30], defaultRes: '1080x1920', defaultFps: 30, maxSec: 90, maxMb: 4096, note: 'Reels / feed: 9:16, up to 90 s and ~4 GB.' },
  { id: 'tiktok', label: 'TikTok', res: ['720x1280', '1080x1920'], fps: [24, 30, 60], defaultRes: '1080x1920', defaultFps: 30, maxSec: 600, maxMb: 500, note: 'Keep clips ≤60 s, 9:16 and under 500 MB.' },
  { id: 'youtube', label: 'YouTube Shorts', res: ['720x1280', '1080x1920'], fps: [24, 30, 60], defaultRes: '1080x1920', defaultFps: 30, maxSec: 180, maxMb: 2000, note: 'Shorts: 9:16, up to 3 min (180 s), ~2 GB cap.' },
];

export const POSTER_SIZES = ['1024x1024', '1024x1536', '1536x1024', '768x1024'];

export const SAMPLE_WORKFLOW = `{
  "3": { "class_type": "KSampler", "inputs": { "seed": 0, "steps": 25, "cfg": 7.0, "sampler_name": "dpmpp_2m", "scheduler": "karras", "denoise": 1.0, "model": ["4", 0], "positive": ["6", 0], "negative": ["7", 0], "latent_image": ["5", 0], "vae": ["4", 2] } },
  "4": { "class_type": "CheckpointLoaderSimple", "inputs": { "ckpt_name": "your_checkpoint.safetensors" } },
  "5": { "class_type": "EmptyLatentImage", "inputs": { "width": 768, "height": 768, "batch_size": 1 } },
  "6": { "class_type": "CLIPTextEncode", "inputs": { "text": "{{prompt}}", "clip": ["4", 1] } },
  "7": { "class_type": "CLIPTextEncode", "inputs": { "text": "blurry, low quality", "clip": ["4", 1] } },
  "8": { "class_type": "VAEDecode", "inputs": { "samples": ["3", 0], "vae": ["4", 2] } },
  "9": { "class_type": "SaveImage", "inputs": { "filename_prefix": "aigen", "images": ["8", 0] } }
}`;

export const STATUS_STYLES = {
  pending: 'bg-slate-800 text-slate-400',
  queued: 'bg-slate-700 text-slate-200',
  running: 'bg-amber-500/20 text-amber-300 animate-pulse',
  finalizing: 'bg-sky-500/20 text-sky-300 animate-pulse',
  done: 'bg-emerald-500/20 text-emerald-300',
  skipped: 'bg-slate-700 text-slate-400',
  error: 'bg-rose-500/20 text-rose-300',
  cancelled: 'bg-slate-700 text-slate-300',
};

export const STATUS_LABELS = {
  queued: 'Queued', running: 'Running', finalizing: 'Finalizing', done: 'Done', error: 'Error', cancelled: 'Cancelled', pending: 'Pending', skipped: 'Skipped',
};

export const ADVERT_STAGES = [
  { id: 'storyboard', label: 'Storyboard' },
  { id: 'script', label: 'Script' },
  { id: 'video', label: 'Video' },
  { id: 'music', label: 'Music' },
  { id: 'voice', label: 'Voiceover' },
  { id: 'mux', label: 'Render MP4' },
];

/** Canvas sizes MiniMax H3 can render - short edge must be 768, area capped at 768*1344. */
export const STORYBOARD_RESOLUTIONS = [
  { value: '1344x768', label: '1344x768 (16:9 landscape)' },
  { value: '768x1344', label: '768x1344 (9:16 portrait)' },
];

export const STUDIO_CTA = { image: 'Generate image', poster: 'Create poster', video: 'Generate video', audio: 'Generate audio', custom: 'Run workflow', editImage: 'Process image' };
export const MARKET_CTA = { ad: 'Generate ad copy', social: 'Generate social post', blog: 'Write blog article', product: 'Write product description', tagline: 'Write taglines', script: 'Write advert script', seo: 'Generate SEO pack' };

export function estimateVideoMb(res, fps, seconds) {
  const [w, h] = String(res).split('x').map(Number);
  if (!w || !h || !fps || !seconds) return 0;
  return (w * h * fps * seconds * 0.1) / 8 / 1048576;
}

export function fmtMb(mb) {
  if (!mb) return '0 MB';
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`;
  return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
}

/**
 * MUSIC MODELS for Master Video Maker.
 *
 * `fallback` is not decoration: ACE-Step is the only one with a local weight
 * already on disk (checkpoints/ace_step_v1_3.5b.safetensors), so if the chosen
 * model is missing the pipeline falls back to it rather than failing the job.
 */
export const MUSIC_MODELS = [
  { id: 'ace_step_v1_3.5b.safetensors', label: 'ACE-Step 1.5 3.5B (local, recommended)', local: true, fallback: true, note: 'Installed. Instrumental beds, tech/epic prompts.' },
  { id: 'minimax-music-3', label: 'MiniMax Music 3 (needs model file)', local: false, note: 'In ComfyUI 0.42.1 as MiniMaxMusic3TextEncode. Falls back to ACE-Step.' },
  { id: 'yue-2', label: 'YuE 2 (song generation, needs model file)', local: false, note: 'Full song structure incl. vocals. Falls back to ACE-Step.' },
  { id: 'sonilo', label: 'Sonilo Text/Video to Music (needs model file)', local: false, note: 'Music driven by the finished video. Falls back to ACE-Step.' },
];

/**
 * VIDEO MODELS. `fallback` is the one proven on this box (Wan 2.1 T2V 1.3B,
 * 2.64 GB, fits the 16 GB card) so a missing choice degrades instead of dying.
 */
export const VIDEO_MODELS = [
  { id: 'wan2.1_t2v_1.3B_bf16.safetensors', label: 'Wan 2.1 T2V 1.3B (local, fast, recommended)', local: true, fallback: true, note: 'Text to video. ~2.6 GB, fast on a 16 GB card.' },
  { id: 'minimax_h3_fl2va_pruned_int8_convrot.safetensors', label: 'MiniMax H3 FL2VA (video WITH audio, image to video)', local: true, note: 'First/last frame to video+audio. ~19.5 GB, heavier.' },
  { id: 'ltxv', label: 'LTXV (lightweight, needs model file)', local: false, note: 'Fast LTX preview. Falls back to Wan 2.1.' },
];

export const DEFAULT_MUSIC_MODEL = MUSIC_MODELS.find((m) => m.fallback)?.id || MUSIC_MODELS[0].id;
export const DEFAULT_VIDEO_MODEL = VIDEO_MODELS.find((m) => m.fallback)?.id || VIDEO_MODELS[0].id;
