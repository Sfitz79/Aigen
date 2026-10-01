#!/usr/bin/env node

/**
 * Multi-Platform Social Orchestrator
 *
 * Reads an agent prompt, generates platform-specific content via Ollama,
 * then optionally publishes to selected platforms.
 *
 * Usage:
 *   node src/lib/run_social.js --topic "RTX 5060 Ti build guide" --platforms tiktok,reddit,x --publish
 *   node src/lib/run_social.js --topic "Budget build under £500" --platforms all
 *   node src/lib/run_social.js --agent reddit_community --topic "My first SFF build" --dry-run
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateText } from './llm.js';
import { readModelIntel } from './modelIntel.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const AGENTS_DIR = path.resolve(__dirname, '../../.agents');

const ALL_PLATFORMS = ['tiktok', 'instagram', 'facebook', 'x', 'linkedin', 'reddit', 'youtube'];

function parseArgs() {
  const args = process.argv.slice(2);
  const opts = { platforms: [], dryRun: false, publish: false, topic: '', agent: '', videoSubject: '' };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--topic' || args[i] === '-t') opts.topic = args[++i] || '';
    else if (args[i] === '--platforms' || args[i] === '-p') {
      const val = args[++i] || '';
      opts.platforms = val === 'all' ? [...ALL_PLATFORMS] : val.split(',').map((s) => s.trim().toLowerCase());
    }
    else if (args[i] === '--agent' || args[i] === '-a') opts.agent = args[++i] || '';
    else if (args[i] === '--dry-run') opts.dryRun = true;
    else if (args[i] === '--publish') opts.publish = true;
    else if (args[i] === '--video-subject') opts.videoSubject = args[++i] || '';
  }
  if (!opts.topic) { console.error('Error: --topic is required'); process.exit(1); }
  if (!opts.platforms.length) opts.platforms = ['tiktok', 'youtube', 'instagram'];
  return opts;
}

function loadAgentPrompt(agentName) {
  if (!agentName) return '';
  const file = path.join(AGENTS_DIR, `${agentName}.md`);
  if (!fs.existsSync(file)) {
    console.warn(`Agent file not found: ${file}`);
    return '';
  }
  return fs.readFileSync(file, 'utf8');
}

function getPlatformRules(platform) {
  const rules = {
    tiktok: { maxCaption: 2200, maxHashtags: 5, tone: 'energetic, direct, Gen-Z-friendly, short punchy sentences', cta: 'Follow for more, link in bio' },
    instagram: { maxCaption: 2200, maxHashtags: 30, tone: 'visual-first, lifestyle, aspirational', cta: 'Save this, tag a mate' },
    facebook: { maxCaption: 63206, maxHashtags: 3, tone: 'conversational, community-focused, slightly longer form', cta: 'Share your thoughts below' },
    x: { maxCaption: 280, maxHashtags: 3, tone: 'ultra-concise, punchy, news-worthy', cta: 'RT if you agree' },
    linkedin: { maxCaption: 3000, maxHashtags: 5, tone: 'professional, value-led, industry insights', cta: 'Follow for more insights' },
    reddit: { maxCaption: 500, maxHashtags: 0, tone: 'authentic, community-first, value-driven, NEVER salesy', cta: 'Happy to answer questions', note: 'Use subreddit flair, not hashtags. No emoji in titles.' },
    youtube: { maxCaption: 5000, maxHashtags: 15, tone: 'informative, keyword-rich, with subscribe CTA', cta: 'Subscribe, like, hit the bell' },
  };
  return rules[platform] || { maxCaption: 2000, maxHashtags: 5, tone: 'professional', cta: 'Check out our website' };
}

function loadAgentKnowledge() {
  const parts = [];
  try {
    const brief = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'content', 'brand-knowledge.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (brief) {
      parts.push(`=== BRAND KNOWLEDGE ===\nBrand: pctechguyonline.com (UK custom gaming PC builder)\nVoice: ${brief.voice || 'Enthusiast, knowledgeable, authentic'}\nAudience: ${brief.audience || 'UK gamers and PC buyers'}\nKey USPs: 2-year warranty, hand-built in the UK, thermal tested, free build & testing.`);
    }
  } catch {}
  try {
    const webIntel = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'content', 'web-intelligence.json'), 'utf8').replace(/^\uFEFF/, ''));
    if (webIntel && Array.isArray(webIntel.findings) && webIntel.findings.length) {
      parts.push(`=== LIVE WEB & MARKET INTELLIGENCE ===\n${webIntel.findings.slice(0, 5).map((f) => `- ${f.topic || f.title}: ${f.insight || f.summary || ''}`).join('\n')}`);
    }
  } catch {}
  try {
    // readModelIntel(), not a direct bundle read: it prefers the value this
    // instance wrote, so the social run and the Models panel cannot disagree
    // about which model list is current. Falls back to the bundled seed.
    const modelIntel = readModelIntel();
    if (modelIntel && Array.isArray(modelIntel.models)) {
      parts.push(`=== AI MODEL & CAPABILITY DATA ===\nAvailable Models: ${modelIntel.models.slice(0, 6).map((m) => m.name || m.id).join(', ')}`);
    }
  } catch {}
  return parts.join('\n\n');
}

async function generatePlatformContent(topic, platform, agentPrompt) {
  const rules = getPlatformRules(platform);
  const knowledgeContext = loadAgentKnowledge();
  const systemPrompt = `You are a specialized AI agent and social media content expert for pctechguyonline.com, a UK custom PC retailer.
${agentPrompt ? `\nAgent instructions:\n${agentPrompt}\n` : ''}
${knowledgeContext ? `\n${knowledgeContext}\n` : ''}
Generate a single social media post for ${platform.toUpperCase()}.

Platform rules:
- Tone: ${rules.tone}
- Max caption: ${rules.maxCaption} characters
- Max hashtags: ${rules.maxHashtags} (use flair on Reddit, not hashtags)
- CTA style: ${rules.cta}
${rules.note ? `- Special note: ${rules.note}` : ''}
- UK English throughout (optimised, customised, £)
- Sound like a real enthusiast, not corporate marketing
- You have full web access and AI knowledge database integration — ensure all hardware specs, prices, and features are accurate.`;

  const prompt = `Create a ${platform} post about: "${topic}"

Return JSON with exactly these keys:
{
  "title": "Post title (Reddit only, or YouTube)",
  "caption": "The post content, formatted for ${platform}",
  "hashtags": ["array", "of", "hashtags"],
  "subreddit": "suggested subreddit (Reddit only)",
  "flair": "suggested flair (Reddit only)"
}`;

  const raw = await generateText({ system: systemPrompt, prompt, json: true, temperature: 0.7, maxTokens: 2000 });
  let data;
  try { data = typeof raw === 'string' ? JSON.parse(raw.replace(/```json|```/g, '').trim()) : raw; }
  catch { data = { caption: raw, hashtags: [] }; }

  // Enforce limits
  if (data.caption && data.caption.length > rules.maxCaption) {
    data.caption = data.caption.slice(0, rules.maxCaption - 3) + '...';
  }
  if (data.hashtags?.length > rules.maxHashtags) {
    data.hashtags = data.hashtags.slice(0, rules.maxHashtags);
  }
  return data;
}

async function publishToPlatform(platform, content, dryRun) {
  if (dryRun) {
    console.log(`\n--- ${platform.toUpperCase()} (DRY RUN) ---`);
    if (content.title) console.log(`Title: ${content.title}`);
    console.log(`Caption: ${content.caption}`);
    if (content.hashtags?.length) console.log(`Hashtags: ${content.hashtags.join(', ')}`);
    if (content.subreddit) console.log(`Subreddit: ${content.subreddit}`);
    return { platform, ok: true, dryRun: true };
  }

  try {
    const { publishPost } = await import('./publisher.js');
    const target = {};
    if (platform === 'reddit') {
      target.subreddit = content.subreddit || 'buildapc';
      target.title = content.title || content.caption.split('\n')[0].slice(0, 300);
      target.flair = content.flair;
    }
    const caption = [content.caption, ...(content.hashtags || []).map((h) => h.startsWith('#') ? h : `#${h}`)].filter(Boolean).join('\n\n');
    const results = await publishPost({ message: caption, platforms: [platform], ...target });
    return results[0] || { platform, ok: false, error: 'No result' };
  } catch (err) {
    return { platform, ok: false, error: err.message };
  }
}

async function main() {
  const opts = parseArgs();
  const agentPrompt = loadAgentPrompt(opts.agent);

  console.log(`\n=== Multi-Platform Social Orchestrator ===`);
  console.log(`Topic: ${opts.topic}`);
  console.log(`Platforms: ${opts.platforms.join(', ')}`);
  console.log(`Agent: ${opts.agent || '(default)'}`);
  console.log(`Mode: ${opts.dryRun ? 'DRY RUN' : opts.publish ? 'PUBLISH' : 'GENERATE ONLY'}\n`);

  const allResults = [];

  for (const platform of opts.platforms) {
    process.stdout.write(`Generating ${platform} content...`);
    try {
      const content = await generatePlatformContent(opts.topic, platform, agentPrompt);
      console.log(' Done');

      const result = await publishToPlatform(platform, content, opts.dryRun || !opts.publish);
      allResults.push({ ...result, content });
    } catch (err) {
      console.log(` Error: ${err.message}`);
      allResults.push({ platform, ok: false, error: err.message });
    }
  }

  console.log(`\n=== Results ===`);
  for (const r of allResults) {
    const status = r.ok ? (r.dryRun ? 'DRY RUN' : 'OK') : 'FAILED';
    console.log(`  ${r.platform}: ${status}${r.error ? ` — ${r.error}` : ''}`);
  }

  // Save output
  const outputFile = path.join(process.cwd(), 'public', 'schedule', `social-output-${Date.now()}.json`);
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(outputFile, JSON.stringify({ topic: opts.topic, platforms: opts.platforms, results: allResults }, null, 2), 'utf8');
  console.log(`\nOutput saved to: ${outputFile}`);
}

main().catch((err) => { console.error('Fatal:', err.message); process.exit(1); });
