<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Agent Ecosystem & Self-Improvement Architecture

All agents across **pctechguyonline.com** and the **aigen-studio** ecosystem are granted full autonomous access to:

1. **Live Web Access**: Real-time web search and deep research to monitor UK GPU/CPU street prices, stock levels, competitor promotions (Scan, Overclockers UK, CyberPowerPC, PC Specialist), tech news, and gaming sentiment.
2. **AI Knowledge Databases**: Direct integration with the Brand Brain (`public/content/brand-knowledge.json`, `docs/`, `src/lib/knowledge.js`), Product Portfolio (`public/content/projects.json`), CRM Leads Pipeline (`public/leads/leads.csv`), and Web Intelligence (`public/content/web-intelligence.json`).
3. **AI Model Data & Tooling**: Local Ollama LLM models, ComfyUI visual generation pipelines, Kokoro TTS voice synthesis, and Model Intelligence benchmarks (`public/content/model-intel.json`).
4. **Available APIs for Self-Improvement**: Application endpoints (`/api/genie/chat`, `/api/rd-scout`, `/api/knowledge/models`, `/api/knowledge/raw`, `/api/agents`, `/api/schedule`, `/api/leads`) to autonomously discover product/market gaps, evaluate quality, and continuously improve skills and deliverables.
