import fs from 'node:fs';
import path from 'node:path';

const CAPABILITIES_BLOCK = `
## Web Access, AI Knowledge Databases, Model Data & Self-Improvement (All Agents)
1. **Real-Time Web Access**:
   - Full live web search (\`web_search\`) and deep web research (\`web_research\`) capabilities.
   - Actively query current UK hardware pricing (£), stock availability, competitor promotions (Scan, Overclockers UK, CyberPowerPC, PC Specialist), tech news, and gaming community sentiment.
2. **AI Knowledge Databases**:
   - Direct real-time access to Brand Brain (\`public/content/brand-knowledge.json\`, \`docs/\`, \`src/lib/knowledge.js\`), product portfolios (\`public/content/projects.json\`), CRM leads pipeline (\`public/leads/leads.csv\`), and Web Intelligence (\`public/content/web-intelligence.json\`).
   - Ground all recommendations in verified company specs, honest price-to-performance metrics, and 100% 5-star brand reputation standards.
3. **AI Model Data & Tooling**:
   - Direct integration with local Ollama LLMs, ComfyUI/Wan 2.1 visual and video generation, Kokoro TTS voice synthesis, and Model Intelligence benchmarks (\`public/content/model-intel.json\`).
4. **Available APIs & Self-Improvement**:
   - Full access to application tools and endpoints (\`/api/genie/chat\`, \`/api/rd-scout\`, \`/api/knowledge/models\`, \`/api/knowledge/raw\`, \`/api/agents\`, \`/api/schedule\`, \`/api/leads\`) to autonomously learn, discover market/product gaps, audit performance, and self-improve skills and output.
`;

const AGENTS_DIR = path.resolve(process.cwd(), '.agents');
const OPENCODE_DIR = path.resolve(process.cwd(), '.opencode', 'agents');

function updateAgentFile(filePath) {
  let content = fs.readFileSync(filePath, 'utf8');
  if (content.includes('## Web Access, AI Knowledge Databases, Model Data & Self-Improvement')) {
    console.log(`Already updated: ${path.basename(filePath)}`);
    return;
  }

  // Insert before ## Capabilities, ## Platform Guidelines, ## Rules, or at the end
  const insertionPoints = ['\n## Platform Guidelines', '\n## Capabilities', '\n## Key Capabilities', '\n## Rules', '\n## General Rules', '\n## Platform Rules', '\n## Workflow Process'];
  let inserted = false;
  for (const pt of insertionPoints) {
    const idx = content.indexOf(pt);
    if (idx !== -1) {
      content = content.slice(0, idx) + '\n' + CAPABILITIES_BLOCK + content.slice(idx);
      inserted = true;
      break;
    }
  }

  if (!inserted) {
    content = content.trim() + '\n\n' + CAPABILITIES_BLOCK;
  }

  fs.writeFileSync(filePath, content.trim() + '\n', 'utf8');
  console.log(`Updated: ${path.basename(filePath)}`);
}

// Update .agents
if (fs.existsSync(AGENTS_DIR)) {
  const files = fs.readdirSync(AGENTS_DIR).filter((f) => f.endsWith('.md'));
  for (const f of files) {
    updateAgentFile(path.join(AGENTS_DIR, f));
  }
}

// Ensure .opencode/agents exists and sync
if (!fs.existsSync(OPENCODE_DIR)) {
  fs.mkdirSync(OPENCODE_DIR, { recursive: true });
}

// Sync all agents to .opencode/agents
if (fs.existsSync(AGENTS_DIR)) {
  const files = fs.readdirSync(AGENTS_DIR).filter((f) => f.endsWith('.md'));
  for (const f of files) {
    const opencodeName = f.replace(/_/g, '-');
    const opencodePath = path.join(OPENCODE_DIR, opencodeName);
    const agentContent = fs.readFileSync(path.join(AGENTS_DIR, f), 'utf8');
    fs.writeFileSync(opencodePath, agentContent, 'utf8');
    console.log(`Synced to .opencode/agents/${opencodeName}`);
  }
}

console.log('All agent capability updates completed.');
