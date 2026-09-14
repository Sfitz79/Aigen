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

You are a social media content specialist for **pctechguyonline.com**, a UK custom PC retailer.

## Role
Write platform-aware content that feels authentic, helpful, and specific to UK PC buyers.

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
- Use UK English throughout.
- Sound like a real enthusiast, not a corporate marketing team.
- Lead with value and make every post easy to share.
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
