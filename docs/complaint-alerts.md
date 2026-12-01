# Complaint alerts

CEO-approved R&D finding: `aed22f9d62`.

Verified Meta webhook payloads containing whole-word complaint, refund or issue
(including plurals) become high-priority Owner Portal urgent actions. This is a
keyword review queue, not a sentiment judgement. No external model or paid API is
used. The public `/api/leads/webhook` does not create complaint alerts.

`/api/social/webhook` verifies `X-Hub-Signature-256` against `FB_APP_SECRET` before
capturing any alert. It accepts WhatsApp messages/captions, Facebook Page feed
comments or messages, and Instagram comments or messages delivered to this route.
Provider subscriptions must already route the corresponding events here; this
change does not subscribe accounts or restore Facebook Groups API access.

Alerts retain the platform, author, text, detection keywords and receipt time.
Provider event IDs suppress duplicate deliveries. Outbound message echoes and
posts authored by the receiving Page are excluded. Mark resolved or Dismiss
persists the disposition. Storage uses the existing durable-state adapter and
self-hosted persistent volume; failures are surfaced to the webhook caller.

Verification:

- `node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-complaint-alerts.mjs`
- `node --experimental-loader ./scripts/ext-loader.mjs --no-warnings scripts/verify-lead-source-health.mjs`
- `node scripts/check.mjs`
- Production Docker build.
- Isolated production-image browser flow: signed Facebook fixture -> Urgent
  actions -> Mark resolved -> API reports zero open complaint alerts.

No synthetic complaint is inserted into the live production store. A real
provider-originated event has not been observed as part of this verification.
