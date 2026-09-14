# Self-Hosted FOSS Tools for Aigen Studio

Status: Active deployment stack for pctechguyonline.com / aigen-studio / PCTechGuy business operations.

---

## Full Stack Overview

| Tool | Purpose | Port | Tech | License |
|------|---------|------|------|---------|
| **Matomo** | Privacy-first web/app analytics | 8080 | PHP/MariaDB | GPL-3.0 |
| **Listmonk** | Newsletter + subscriber/email management | 9000 | Go/PostgreSQL | AGPL-3.0 |
| **Activepieces** | Workflow automation (Zapier alternative) | 8081 | Node.js/PG/Redis | MIT |
| **Mixpost** | Social media scheduling & management | 8082 | Laravel/MySQL | MIT (Lite) |
| **LinkStack** | Self-hosted link-in-bio (Linktree alt) | 8090 | PHP/SQLite | MIT |
| **Aigen Studio** | AI content generation platform | 3000 | Next.js | — |
| **AnythingLLM** | RAG/knowledge-base assistant | — | Node.js | MIT |
| **Ollama** | Local LLM inference | 11434 | Go | MIT |

---

## Deployment

All services deploy via a single Docker Compose stack:

```bash
cd deployment/self-hosted
# Edit .env files with real passwords FIRST
docker compose up -d
```

See `deployment/self-hosted/README.md` for full deployment guide.

### Port Map

| Port | Service | URL |
|------|---------|-----|
| 3000 | Aigen Studio | http://localhost:3000 |
| 8080 | Matomo Analytics | http://localhost:8080 |
| 8081 | Activepieces Automation | http://localhost:8081 |
| 8082 | Mixpost Social Media | http://localhost:8082 |
| 8090 | LinkStack Link Page | http://localhost:8090 |
| 9000 | Listmonk Newsletter | http://localhost:9000 |
| 11434 | Ollama LLM | http://localhost:11434 |

---

## Tool Details

### Matomo — Analytics
- **Replaces:** Google Analytics
- **Why:** GDPR-safe, self-hosted, no data leaves our server
- **Setup:** Open http://localhost:8080, run web installer
- **Integration:** Paste Matomo tracking snippet into aigen-studio pages

### Listmonk — Newsletter/Email
- **Replaces:** Mailchimp, ConvertKit
- **Why:** Single binary, lightweight, unlimited subscribers, no per-contact pricing
- **Setup:** Run `docker compose exec listmonk ./listmonk --install` then open http://localhost:9000
- **Integration:** Marketing Genie drafts newsletter → pushed to Listmonk campaign queue

### Activepieces — Workflow Automation
- **Replaces:** Zapier, Make, IFTTT
- **Why:** MIT license (no copyleft), 400+ integrations, AI agents, MCP support, unlimited tasks when self-hosted
- **Setup:** Open http://localhost:8081, create admin account
- **Key workflows to build:**
  - "New blog post published → auto-share to social media via Mixpost"
  - "Matomo spike detected → send alert to Listmonk subscriber list"
  - "AI generates content → save to Listmonk campaign queue"
  - "RSS feed update → auto-curate and schedule social posts"
- **Cost savings:** ~$73/mo Zapier → $0/mo self-hosted Activepieces

### Mixpost — Social Media Management
- **Replaces:** Buffer, Hootsuite, Later
- **Why:** Laravel-based (matches our stack), no subscription, full control
- **Setup:** Open http://localhost:8082, connect social accounts
- **Features:** Content calendar, queue management, cross-platform posting, analytics
- **Note:** Lite version is free. Pro version adds team features (one-time license fee)
- **Integration:** Activepieces can trigger Mixpost API for automated scheduling

### LinkStack — Link-in-Bio Page
- **Replaces:** Linktree, Lnk.Bio
- **Why:** Self-hosted, custom branding, no "Linktree" watermark, ~30MB RAM
- **Setup:** Open http://localhost:8090, run setup wizard
- **Use case:** Single link in all social media bios → pctechguyonline.com, pctechguy.app, newsletter signup, etc.
- **Note:** Uses SQLite internally, no external database needed

---

## Integration Ideas

### Marketing Pipeline
```
Aigen Studio generates content
        ↓
Activepieces picks up via webhook
        ↓
Schedules to Mixpost (social media)
        ↓
Also pushes to Listmonk (newsletter)
        ↓
Matomo tracks all engagement
        ↓
Activepieces reports back to Aigen Studio
```

### Automation Examples
1. **Blog Post → Social Media:** Activepieces watches RSS feed, auto-schedules to Mixpost
2. **Newsletter → Analytics:** Listmonk campaign sends → Matomo tracks opens/clicks → report in dashboard
3. **AI Content → Multi-channel:** Aigen generates post → Activepieces distributes to social + email + link page
4. **Competitor Monitoring:** Activepieces scrapes competitor sites → feeds to AnythingLLM for analysis

---

## Evaluated But Not Deployed

| Tool | Why Not Deployed |
|------|-----------------|
| **Odysseus** | Too broad, wrong license (AGPL), duplicates our focused tools |
| **Helio** | Heavy (8GB RAM), overkill for solo operator. Keep in mind for future |
| **Mautic** | Heavy (PHP/Symfony, 4-8GB RAM), slowing community. Listmonk is better for our scale |
| **NetSendo** | Duplicate of Listmonk + Mixpost combo |
| **ReachHub** | Duplicate of Activepieces + Listmonk combo |
| **Pages CMS** | Not needed until we migrate blog to JAMstack |
| **n8n** | AGPL license concerns, Activepieces (MIT) is better fit |
| **1Panel** | VPS control panel — evaluate when deploying to production VPS |

---

## API Reference Catalogues

These are not tools to deploy, but valuable reference resources:

### cporter202/API-mega-list
- **URL:** https://github.com/cporter202/API-mega-list
- **What:** 10,498 Apify-hosted APIs across 18 categories
- **Useful categories for us:**
  - `marketing-apis` (290) — social posting, analytics, campaigns
  - `seo-tools-apis` (903) — keyword research, ranking checks
  - `social-media-apis` (2,786) — Twitter, Facebook, LinkedIn, YouTube
  - `ai-apis` (1,555) — LLM APIs, image gen, TTS
  - `mcp-servers-apis` (289) — MCP servers for agent integration

### cporter202/scraping-apis-for-devs
- **URL:** https://github.com/cporter202/scraping-apis-for-devs
- **What:** 2,622 scraping APIs across 17 categories
- **Useful categories for us:**
  - Social media scraping
  - E-commerce price monitoring (PC components)
  - SEO data extraction
  - AI-powered web fetching

### How to Use These
When building a feature that needs an API (e.g., "add Twitter posting to Activepieces"), check these catalogues first instead of building from scratch.

---

## Security Checklist

Before exposing any service publicly:

- [ ] Change ALL default passwords in .env files
- [ ] Enable Matomo opt-out for GDPR
- [ ] Set `AP_ENVIRONMENT=prod` and disable telemetry in Activepieces
- [ ] Use Cloudflare (free) for SSL + caching in front of public domains
- [ ] Keep email volume within SMTP provider's free tier (~300/day)
- [ ] Back up all Docker volumes regularly
- [ ] Never expose Docker ports directly to the internet without a reverse proxy
- [ ] Use `localhost` binding for services that should only be accessible locally

---

## Sources

- Federation of Small Businesses: zero-cost marketing tools guide
- CodeWords: open source marketing automation cost analysis
- Sealos: open source marketing toolkit overview
- Activepieces documentation: https://www.activepieces.com/docs
- Mixpost documentation: https://docs.mixpost.app
- LinkStack documentation: https://docs.linkstack.org
- RepoDir: https://repodir.com (tool discovery)
- cporter202/API-mega-list: https://github.com/cporter202/API-mega-list
- cporter202/scraping-apis-for-devs: https://github.com/cporter202/scraping-apis-for-devs

## Tool Discovery Sources (for Marketing Genie)

Scan these to find open-source tools that improve both the app and the business:

- **RepoDir:** https://repodir.com (GitHub repo directory)
- **GitHub Collections:** https://github.com/collections
- **Reddit r/LocalLLaMA:** https://www.reddit.com/r/LocalLLaMA/
- **Reddit r/AI_Agents:** https://www.reddit.com/r/AI_Agents/
- **TrendingRepo:** https://trendingrepo.com (real-time GitHub trend radar)
- **OSSInsight:** https://ossinsight.io (GitHub analytics & trending)

Cross-check community claims (especially Reddit) against official GitHub/docs before recommending. Record any chosen additions here.
