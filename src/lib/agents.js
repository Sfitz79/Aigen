import fs from 'node:fs';
import path from 'node:path';

export const AGENTS_DIR = path.resolve(process.cwd(), '.agents');

export function sanitizeAgentName(value = '') {
  const candidate = String(value || '').trim();
  if (!candidate) return '';
  const normalized = candidate
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalized || '';
}

export function ensureAgentsDir() {
  fs.mkdirSync(AGENTS_DIR, { recursive: true });
  return AGENTS_DIR;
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

export function listAgents() {
  ensureAgentsDir();
  const entries = fs.readdirSync(AGENTS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
    .map((entry) => {
      const filePath = path.join(AGENTS_DIR, entry.name);
      const stat = fs.statSync(filePath);
      const name = path.basename(entry.name, '.md');
      return {
        id: name,
        name,
        file: entry.name,
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
        content: fs.readFileSync(filePath, 'utf8'),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return entries;
}

export function readAgent(name) {
  const safeName = sanitizeAgentName(name);
  if (!safeName) {
    throw new Error('Missing or invalid agent name.');
  }

  const filePath = path.join(AGENTS_DIR, `${safeName}.md`);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Agent "${safeName}" does not exist.`);
  }

  const stat = fs.statSync(filePath);
  return {
    id: safeName,
    name: safeName,
    file: `${safeName}.md`,
    size: stat.size,
    updatedAt: stat.mtime.toISOString(),
    content: fs.readFileSync(filePath, 'utf8'),
  };
}

export function writeAgent({ name, content }) {
  const safeName = sanitizeAgentName(name);
  if (!safeName) {
    throw new Error('A valid agent name is required.');
  }

  ensureAgentsDir();
  const text = typeof content === 'string' && content.trim() ? content.trim() : defaultAgentTemplate(safeName);
  const filePath = path.join(AGENTS_DIR, `${safeName}.md`);
  fs.writeFileSync(filePath, `${text.trim()}\n`, 'utf8');
  return readAgent(safeName);
}

export function deleteAgent(name) {
  const safeName = sanitizeAgentName(name);
  if (!safeName) {
    throw new Error('Missing or invalid agent name.');
  }

  const filePath = path.join(AGENTS_DIR, `${safeName}.md`);
  if (!fs.existsSync(filePath)) {
    return false;
  }

  fs.unlinkSync(filePath);
  return true;
}
