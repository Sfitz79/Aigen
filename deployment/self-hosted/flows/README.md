# Studio Content Distribution — Activepieces Flow

> **Direct distribution is LIVE (2026-09-09):** the Studio now fans out every successful
> publish **directly** to Matomo (event tracking) and Listmonk (draft newsletter campaign)
> with zero external orchestration — see `src/lib/socialPipeline.js` (`distributePost`).
> The Activepieces webhook below is the *optional* richer path for custom flows; you can
> build it at leisure. **Required config to complete the direct path:** `MATOMO_API_TOKEN`,
> `MATOMO_SITE_ID`, `LISTMONK_API_TOKEN` (already set in prod `.env.local` as of 2026-09-09).

Build the content-distribution pipeline in **Activepieces** (`http://localhost:8081`).
The Studio already pushes a `studio/publish` event to a webhook for EVERY successful
publish (Facebook / Instagram / X / LinkedIn posts created by the Genie, scheduler or
auto-pilot). This flow fans that event out to Mixpost, Listmonk and Matomo.

## What the Studio sends

`POST {ACTIVEPIECES_WEBHOOK_URL}` with `Content-Type: application/json`:

```json
{
  "event": "studio/publish",
  "at": "2026-09-09T18:00:00.000Z",
  "scheduleId": "sched-123",
  "message": "The post caption...",
  "platforms": ["facebook", "instagram"],
  "imageUrl": "https://.../api/media?f=genie-123.png",
  "videoUrl": "https://.../api/media?f=genie-123.webm",
  "results": [{ "platform": "facebook", "ok": true, "id": "123" }]
}
```

## Build the flow (≈5 minutes in the AP editor)

1. **New flow** → name it `Studio Content Distribution`.
2. **Trigger**: add a **Webhook** trigger.
   - Enable the *Respond with JSON* / acknowledge immediately.
   - Click **Copy URL** after enabling — this is your `ACTIVEPIECES_WEBHOOK_URL`.
   - Enable the flow so the webhook goes live.
3. Optional branch: use a **Router** after the trigger so each tool is optional:
   - Branch A → Matomo (always track — cheap, local, no token hassle to start).
   - Branch B → Listmonk (only if `Listmonk API token` set).
   - Branch C → Mixpost (only when Mixpost social accounts + API token exist).

## Steps

### 1. Matomo — track the publish

**HTTP Request** (POST) to `http://localhost:8080/matomo.php` (or container name
`http://matomo` from inside the AP network):

Query/form params:
```
idsite=1
rec=1
action_name={message first 100 chars}
url={message CTA or site}
e_c=Social
e_a=Publish
e_n={platforms joined}
token_auth={MATOMO_API_TOKEN}
```

Token: Matomo → *Administration → Security → Auth tokens*. Create one for the app.
Site ID `1` is the default first site created during install.

### 2. Listmonk — queue a "new on pctechguyonline" newsletter

**HTTP Request** (POST) to `http://localhost:9000/api/campaigns` with header
`Auth-Token: {LISTMONK_API_TOKEN}` (listmonk token = Admin → Settings → API token,
or the admin login used at setup).

Body (richtext):
```json
{
  "name": "Social digest {{at}}",
  "subject": "Fresh from pctechguyonline",
  "lists": [{ "id": 1 }],
  "from_email": "info@pctechguyonline.com",
  "content_type": "richtext",
  "body": "<p>New post:</p><blockquote>{{message}}</blockquote><p>View: {{imageUrl}}</p>"
}
```
Then schedule/send it: `POST /api/campaigns/{id}` (manual campaign) or create a
campaign with a `send_at` timestamp for scheduled sending.

### 3. Mixpost — publish to social platforms (after accounts + token configured)

Mixpost's public API (docs.mixpost.app/api) is `POST <core_path>/api/{workspaceUuid}/posts`
with `Authorization: Bearer {MIXPOST_API_TOKEN}`. You need the workspace UUID from
`GET http://localhost:8082/mixpost/api/workspaces` (first `data[].uuid`). The Studio's
`src/lib/socialPipeline.js` resolves all of this automatically — it discovers the
workspace, lists connected accounts and publishes with a versions[] payload, using
`schedule_now: true` for immediate posting. Only enable this branch once Mixpost social
accounts are connected (see checklist below); until then the flow still works for
Matomo + Listmonk.

## Mixpost — Simon-side setup checklist (OAuth accounts + API)

1. Open **http://localhost:8082** → log in with the Mixpost admin created at deploy.
2. **Connect accounts**: Dashboard → *Accounts* → connect X / Facebook / LinkedIn
   (options: connect via Mixpost's bundled OAuth config, or bring your own app keys for
   each provider). Mixpost supports X / FB / IG / LinkedIn / TikTok / YouTube / Bluesky /
   Pinterest / Mastodon / Threads — connect the ones Simon wants scheduled from the Studio.
3. **Create an Access Token**: user menu (top-right) → *Access Tokens* → **Create** → name it
   (e.g. "aigen-studio") → copy the token (shown once) into `MIXPOST_API_TOKEN` in `.env.local`.
   The API is enabled by default once a token exists — no separate "enable API" toggle.
4. Restart the Studio (`node server.js`) and verify `GET /api/social-pipeline` shows
   **mixpost: connected**. The `POST /api/social-pipeline` test will then attempt a
   real Mixpost publish too.

## Environment variables (Studio `.env.local`)

```bash
# Activepieces webhook (from step 2 URL)
ACTIVEPIECES_WEBHOOK_URL=https://carless-fade-neurology.ngrok-free.dev/api/v1/webhooks/xxxx  # or http://localhost:8081/webhooks/...
ACTIVEPIECES_API_KEY=e7b57be59e4a3adc61cc7812cd2e77a5   # same as AP_API_KEY in activepieces.env

# Listmonk
LISTMONK_URL=http://localhost:9000
LISTMONK_API_TOKEN=
LISTMONK_LIST_ID=1

# Mixpost (token from user menu → Access Tokens → Create; workspace UUID auto-discovered)
MIXPOST_URL=http://localhost:8082
MIXPOST_API_TOKEN=

# Matomo
MATOMO_URL=http://localhost:8080
MATOMO_API_TOKEN=
MATOMO_SITE_ID=1
```

## Verify

`GET http://localhost:3000/api/social-pipeline` → shows which tools are configured.

`POST http://localhost:3000/api/social-pipeline` with `{"message":"test"}` → pushes a
test `studio/publish` event to the webhook. Check the AP flow **Runs** screen for a
successful run and the Matomo **Events** report (Social→Publish).

## Notes

- The push from Studio is **fire-and-forget**: a slow/down Activepieces never blocks
  a real publish.
- Missing files are already dropped at publish time (the Studio refuses to send
  "fake" media URLs), so the webhook payload only ever references real media.