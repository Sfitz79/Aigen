import fs from 'node:fs';
import path from 'node:path';

const ON_VERCEL = process.env.VERCEL === '1';

/**
 * WHERE AGENTS LIVE
 * -----------------
 * The bundled .agents directory is the SEED: 26 shipped agent definitions that
 * are part of the source tree.
 *
 * It is also, on Vercel, READ-ONLY. process.cwd() is /var/task, so every write
 * threw:
 *
 *   EROFS: read-only file system, open '/var/task/.agents/<name>.md'   (HTTP 500)
 *
 * That produced the worst possible symptom for the Agents tab: LISTING worked
 * (readdirSync + readFileSync are fine, and mkdirSync recursive is a no-op when
 * the directory already exists), so the panel filled with all 26 agents and
 * looked healthy - while saving, editing, creating and deleting an agent every
 * one returned 500. Reading fine is exactly what hid the write failure.
 *
 * This mirrors the runtimeStore rule already used by content, trends, market,
 * creatorFeeds, videoPipeline and ownerPortal:
 *   - Locally the ORIGINAL directory is used, so local behaviour, the repo and
 *     every existing script are completely unchanged.
 *   - On Vercel, writes land in a writable temp dir and reads prefer it before
 *     falling back to the bundled seed.
 *
 * HONEST LIMITATION - read this before promising persistence: /tmp on Vercel is
 * per-instance and ephemeral. An agent saved through the studio will be visible
 * to later reads in the SAME warm instance, but it will NOT survive a cold
 * start and will NOT be visible to a different instance. Durable agent storage
 * needs a real store (Neon/KV/blob), not /tmp. This fixes the 500 and makes the
 * feature work; it does not make it durable.
 */
function bundleAgentsDir() {
  return path.resolve(process.cwd(), '.agents');
}

function writableAgentsDir() {
  return ON_VERCEL
    ? path.join('/tmp', 'aigen-local', 'runtime', '.agents')
    : bundleAgentsDir();
}

export const AGENTS_DIR = bundleAgentsDir();

export function sanitizeAgentName(value = '') {
  const candidate = String(value || '').trim();
  if (!candidate) return '';
  const normalized = candidate
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || '';
}

/** Ensure the WRITABLE directory exists. Never throws on a read-only bundle. */
export function ensureAgentsDir() {
  const dir = writableAgentsDir();
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    throw new Error(
      `Could not prepare the agent directory at ${dir}: ${err?.message || err}`
    );
  }
  return dir;
}

export function defaultAgentTemplate(name = 'new_agent') {
  const label = String(name || 'new_agent').replace(/_/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());
  return `# ${label} Agent

You are a specialized AI agent for **pctechguyonline.com**, a UK custom PC retailer and AI tech studio.

## Role & Mandate
Write platform-aware content, conduct research, and execute tasks with deep domain expertise and high standards for UK PC buyers.

## Web Access, AI Knowledge Databases, Model Data & Self-Improvement (All Agents)
1. **Live Web Access**:
   - You have full real-time access to live web search and deep page research.
   - Use live web search to verify current GPU/CPU street pricing, UK availability, competitor campaigns (Scan, Overclockers UK, CyberPowerPC, PC Specialist), and trending community discussions.
2. **AI Knowledge Databases**:
   - Direct integration with the Brand Brain (brand-knowledge.json), Product Portfolio, CRM Leads pipeline, and Web Intelligence.
   - Ground all recommendations in verified company data and 100% 5-star brand reputation standards.
3. **AI Model Data & Tooling**:
   - Direct access to local LLM models (Ollama), image and video generation pipelines (ComfyUI / Wan 2.1), voiceover synthesis (Kokoro TTS), and model intelligence benchmark databases.
4. **Available APIs & Self-Improvement**:
   - Full access to application tools and endpoints (/api/genie/chat, /api/rd-scout, /api/knowledge/models, /api/knowledge/raw, /api/agents, /api/schedule) to continually learn, discover market gaps, audit performance, and self-improve skills.

## Platform Guidelines
### TikTok
- Hook quickly and keep the sentence punchy.
- Use energetic, direct language with a sharp CTA.

### Instagram
- Use a visual-first hook and friendly, aspirational tone.
- Keep the caption readable with line breaks and a clear CTA.

### Facebook
- Keep it conversational and community-led.
- End with a CTA or question to encourage comments.

### X
- Lead with the most interesting point.
- Keep the message concise and unmistakably UK English.

### LinkedIn
- Keep it professional, value-led, and useful.
- Suggest a clear takeaway and a soft CTA.

### Reddit
- Write like a helpful community member, not a salesperson.
- Value beats hype. Do not use hashtags.

## General Rules
- Use UK English throughout (customised, optimised, colour, £ prices).
- Sound like a real enthusiast, not a corporate marketing team.
- Lead with value, verified technical truth, and maximum FPS per pound.
- Never hallucinate hardware specifications or pricing.
- If the user asks for a specific topic, tailor the hook, CTA, and tone to that brief.
`;
}

function readEntry(dir, fileName) {
  const filePath = path.join(dir, fileName);
  const stat = fs.statSync(filePath);
  const name = path.basename(fileName, '.md');
  return {
    id: name,
    name,
    file: fileName,
    size: stat.size,
    updatedAt: stat.mtime.toISOString(),
    content: fs.readFileSync(filePath, 'utf8'),
  };
}

function listFrom(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
    .map((entry) => readEntry(dir, entry.name));
}

export function listAgents() {
  // The writable copy wins over the bundled seed, so an agent edited at runtime
  // shows the edited version rather than the shipped one.
  const byName = new Map();
  for (const entry of listFrom(writableAgentsDir())) byName.set(entry.name, entry);
  for (const entry of listFrom(bundleAgentsDir())) {
    if (!byName.has(entry.name)) byName.set(entry.name, entry);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function readAgent(name) {
  const safeName = sanitizeAgentName(name);
  if (!safeName) {
    throw new Error('Missing or invalid agent name.');
  }

  const fileName = `${safeName}.md`;
  for (const dir of [writableAgentsDir(), bundleAgentsDir()]) {
    if (fs.existsSync(path.join(dir, fileName))) {
      return readEntry(dir, fileName);
    }
  }

  throw new Error(`Agent "${safeName}" does not exist.`);
}

export function writeAgent({ name, content }) {
  const safeName = sanitizeAgentName(name);
  if (!safeName) {
    throw new Error('A valid agent name is required.');
  }

  // Write to the WRITABLE directory. Writing to the bundle is what threw EROFS.
  const dir = ensureAgentsDir();
  const text = typeof content === 'string' && content.trim() ? content.trim() : defaultAgentTemplate(safeName);
  fs.writeFileSync(path.join(dir, `${safeName}.md`), `${text.trim()}\n`, 'utf8');
  return readAgent(safeName);
}

export function deleteAgent(name) {
  const safeName = sanitizeAgentName(name);
  if (!safeName) {
    throw new Error('Missing or invalid agent name.');
  }

  const fileName = `${safeName}.md`;
  // Remove from the writable copy first. A SEEDED agent is deliberately left in
  // the bundle: deleting it from the studio should not edit the deployment, so it
  // reappears from the seed on the next cold start. Say so rather than silently
  // pretending the delete stuck.
  const writable = path.join(writableAgentsDir(), fileName);
  if (fs.existsSync(writable)) {
    fs.unlinkSync(writable);
    const seeded = fs.existsSync(path.join(bundleAgentsDir(), fileName));
    return { deleted: true, seeded, message: seeded ? 'Removed for this instance; the shipped definition returns on the next cold start.' : 'Deleted.' };
  }

  const bundled = path.join(bundleAgentsDir(), fileName);
  if (fs.existsSync(bundled)) {
    return { deleted: false, seeded: true, message: `"${safeName}" is a shipped agent defined in the deployment bundle. It cannot be deleted from the studio - edit it in the repository and redeploy.` };
  }

  return { deleted: false, seeded: false, message: `Agent "${safeName}" does not exist.` };
}
