# Self-Hosted Stack — Aigen Studio + Marketing Tools

Run Aigen Studio alongside free, self-hosted marketing/analytics/automation tools on your own VPS or local machine.

## What's Included

| Service | Port | Purpose | First-Run |
|---------|------|---------|-----------|
| Aigen Studio | 3000 | AI content generation platform | Auto-built |
| Matomo | 8080 | Privacy-first analytics | Web installer |
| Listmonk | 9000 | Newsletter/email management | CLI install |
| Activepieces | 8081 | Workflow automation (Zapier alt) | Web wizard |
| Mixpost | 8082 | Social media scheduling (Buffer alt) | Web wizard |
| LinkStack | 8090 | Link-in-bio page (Linktree alt) | Web wizard |

**Total cost:** ~$6-12/mo VPS + £0 for all software. Replaces Buffer (£11/mo), Linktree (£5/mo), Zapier (£20+/mo).

## Prerequisites
- Docker + Docker Compose installed.
- (For Aigen Studio image/video features) a GPU host running Ollama and ComfyUI directly on the host — they are reached via `host.docker.internal`.

## Quick Start

```bash
# 1. Navigate to the deployment directory
cd deployment/self-hosted

# 2. Edit ALL .env files with real passwords before starting
#    Files to edit:
#    - activepieces.env  (change CHANGE_ME_AP_POSTGRES, encryption key, JWT secret)
#    - mixpost.env       (change CHANGE_ME_MIXPOST_DB, APP_KEY)
#    - docker-compose.yml (change CHANGE_ME_* passwords in Matomo and Listmonk sections)

# 3. Edit ../../.env.local with your Aigen Studio config
cp ../../.env.example ../../.env.local   # then edit ../../.env.local

# 4. Build & run the whole stack
docker compose up -d --build
```

## First-Run Setup (in order)

### 1. Matomo — Analytics (port 8080)
1. Open http://localhost:8080
2. Run the web installer — enter the DB credentials from docker-compose.yml
3. Copy the generated tracking snippet into aigen-studio pages
4. Enable GDPR settings if serving EU users

### 2. Listmonk — Newsletter (port 9000)
1. Install: `docker exec aigen_listmonk ./listmonk --install`
2. Open http://localhost:9000
3. Default login: `listmonk` / `listmonk` (change immediately)
4. Configure SMTP under Settings → Settings (use Brevo or Mailgun free tier, ~300/day)

### 3. Activepieces — Automation (port 8081)
1. Open http://localhost:8081
2. Create your admin account
3. Connect integrations: Matomo, Listmonk, social media accounts
4. Build your first flows:
   - "New blog post → auto-share to social media"
   - "Matomo spike → send alert email via Listmonk"

### 4. Mixpost — Social Media (port 8082)
1. Open http://localhost:8082
2. Complete the setup wizard
3. Connect your social accounts (Twitter, Facebook, LinkedIn, etc.)
4. Start scheduling posts

### 5. LinkStack — Link-in-Bio (port 8090)
1. Open http://localhost:8090
2. Run the setup wizard (site name, admin account)
3. Add your links (pctechguy.app, newsletter signup, etc.)
4. Choose a theme
5. Add the LinkStack URL to your social media bios

## Key Workflows to Build in Activepieces

Once all services are running, connect them with Activepieces:

1. **Content Distribution Pipeline:**
   ```
   Aigen generates content → Activepieces detects → Schedules to Mixpost → Also queues in Listmonk
   ```

2. **Analytics-to-Action:**
   ```
   Matomo detects traffic spike → Activepieces sends alert → Listmonk sends newsletter
   ```

3. **Social Media Automation:**
   ```
   RSS feed update → Activepieces curates → Mixpost schedules across platforms
   ```

## Ports Summary

| Port | Service | URL |
|------|---------|-----|
| 3000 | Aigen Studio | http://localhost:3000 |
| 8080 | Matomo | http://localhost:8080 |
| 8081 | Activepieces | http://localhost:8081 |
| 8082 | Mixpost | http://localhost:8082 |
| 8090 | LinkStack | http://localhost:8090 |
| 9000 | Listmonk | http://localhost:9000 |
| 11434 | Ollama (host) | http://localhost:11434 |

## Aigen Studio Details
- The app is built from the repo root `Dockerfile` (Node 20, `node server.js`).
- It reaches Ollama/ComfyUI on the host through `host.docker.internal` — start them on the host first.
- `public/generated` is persisted in the `aigen_generated` volume so AI outputs survive container rebuilds.

## SMTP (Critical)
Wire Listmonk to an authenticated SMTP provider (Brevo or Mailgun free tier, ~300 emails/day). Never send directly from your VPS — it will land in spam.

## Backups
```bash
# Matomo
docker exec aigen_matomo_db sh -c 'exec mariadb-dump -uroot -p"$MYSQL_ROOT_PASSWORD" matomo' > matomo-backup.sql

# Listmonk
docker exec aigen_listmonk_db pg_dump -U listmonk > listmonk-backup.sql

# Activepieces
docker exec aigen_ap_postgres pg_dump -U postgres activepieces > activepieces-backup.sql

# Mixpost
docker exec aigen_mixpost_db mysqldump -u root -p"$PASSWORD" mixpost_db > mixpost-backup.sql

# LinkStack (just copy the volume)
docker cp aigen_linkstack:/htdocs ./linkstack-backup-$(date +%Y%m%d)
```

## Security Checklist

- [ ] Change ALL `CHANGE_ME_*` passwords in docker-compose.yml and .env files
- [ ] Generate a real Mixpost APP_KEY at https://mixpost.app/tools/encryption-key-generator
- [ ] Generate real Activepieces encryption key and JWT secret
- [ ] Enable Matomo opt-out for GDPR compliance
- [ ] Use Cloudflare (free) for SSL + caching in front of any public domain
- [ ] Never expose Docker ports directly to the internet — use a reverse proxy
- [ ] Keep email volume within SMTP provider's free tier
- [ ] Back up all Docker volumes regularly

## Troubleshooting

**Port already in use:** Change the host port in docker-compose.yml (e.g., `"8081:80"` → `"8091:80"`)

**Activepieces won't start:** Check that `AP_POSTGRES_PASSWORD` in activepieces.env matches what you set

**Mixpost database error:** Ensure MySQL container is healthy before Mixpost starts: `docker compose ps`

**LinkStack shows default page:** Run the setup wizard at http://localhost:8090 before adding content
