# Nextdoor Publish API — research findings (measured 2026-10-27)

Sources fetched live from their own docs (`developer.nextdoor.com`, which publishes an
`llms.txt` index and serves markdown by appending `.md` to any page URL). Nothing here
is from memory.

## Verdict
- The **Publish API exists** (create / edit / delete posts + comments, events,
  for-sale listings) but Nextdoor's API is **closed BETA — access is granted by
  application, reviewed case-by-case** (`reference/sharing-availability.md`,
  updatedAt 2026-09-04). We cannot wire a live lane until approval returns a
  client id + secret.
- The **Share Plugin (ShareKit) is open**, no approval needed — but it is a
  share-button widget for pages, not server-side posting.

## Application (Boss action — form only I can't submit, it is a Google Form)
- Form: https://forms.gle/i2hHc4A9noKJRBGW9 (Publishing API request form)
- Spec asked when applying: "Publish API", **Company Logo**, and **Redirect URI**.
- Redirect URI to submit: `https://social.pctechguy.app/api/social/auth/nextdoor/callback`
  (follows the existing LinkedIn pattern in .env.local; host is already on Cloudflare).
- Contact email to use: info@pctechguyonline.com
- Reply arrives by email; approval is NOT guaranteed.

## Wire-up contract (for when credentials arrive)
- OAuth authorise URL:
  `https://www.nextdoor.com/v3/authorize/?scope=openid%20publish_api%20post:write%20post:read%20profile:read&client_id={CLIENT_ID}&redirect_uri={REDIRECT_URI}`
  (auth.nextdoor.com is global; UK/EU content server is **nextdoor.co.uk**)
- Exchange authorization_code → bearer token (see `sharing-get-access-token`);
  tokens must be **refreshed periodically** (`sharing-refresh-access-token`).
- `GET /me/profiles` returns all profiles on the account (token = account; a
  business account can hold several business profiles). Save the profile ids and
  pass `secure_profile_id` per post.
- Create post: `POST /external/api/partner/v1/post/create/` (server `nextdoor.com`,
  bearer auth)
  - Required: `body_text` (≤ 8,192 bytes)
  - Optional: `hashtag` (no spaces), `media_attachments[]` (≤ 10, public URLs),
    `lat`/`lon`, `smartlink_url`, `secure_profile_id`
  - Response: `{ result: "success", share_link: "https://nextdoor.com/p/{post_share_id}" }`
  - Requires scope `post:write`
- Requires `publish_api` super-scope for the full feature set.

## If approved — implementation sketch in aigen
1. `src/lib/socialAuth.js`: NEXTDOOR_API consts, `nextdoorConsentUrl`,
   `nextdoorExchange`, `nextdoorProfiles`, token store entry `nextdoor`,
   `socialAuthStatus` fields (appConfigured/redirectUris/connected).
2. `src/app/api/social/auth/[provider]/route.js` + `callback/route.js`:
   add `nextdoor` to PROVIDERS + the token-exchange switch.
3. `src/lib/social.js`: `nextdoorPublish({ text, hashtag, mediaUrls, profileId }, token)`.
4. `src/lib/publisher.js`: nextdoor leg (text-native, accepts smartlink_url —
   good fit for product links without paying for media).
5. `src/lib/platformAvailability.js`: add `nextdoor` to the DEFAULT_PUBLISHING_DISABLED
   list with the cost/approval rationale until approved + measured.
6. UI platform card comes free from socialAuthStatus.
