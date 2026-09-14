# PCTG System Optimizer — Quick-sale Licence Plays

**Owner:** Marketing Genie (COO) · **Date:** 2026-09-08 · **Status:** ACTIVE
**Product:** PCTG System Optimizer Pro (Windows desktop app, Electron)
**Pricing (verified brand context):** £30 Standard / £50 PRO + add-ons.
**Delivery (live since 2026-09-08):** GitHub Releases stable URLs + GitHub Pages download page.

> Integrity rule: never claim performance numbers we have not measured. Sell the outcome
> ("faster, cleaner, more manageable PC") in general terms; sell features accurately.
> PCPitstop Optimizer (the free CIC tool) is a SEPARATE brand — never cross-marketed.

---

## The 60-second case

PCTG System Optimizer Pro is a real, shipped Windows app with a £30/£50 price point and a stable
download URL. Every PC build, every local repair, and every warm lead is a licence opportunity.
These plays cost zero budget and start today.

Download URLs (put these everywhere):
- Installer: https://github.com/Sfitz79/pctg-system-optimizer/releases/latest/download/PCTG-Optimizer-Setup.exe
- Portable: https://github.com/Sfitz79/pctg-system-optimizer/releases/latest/download/pctg-optimizer-portable.zip
- Download page: https://sfitz79.github.io/pctg-system-optimizer/

---

## Play 1 — Bundle on every PC build quote (P1 revenue helper)

- **The offer:** every custom build includes a **PCTG System Optimizer Pro licence FREE** (PRO list price £50 — already covered inside the build-price margin model, so it costs the margin, not the buyer).
- **Why it works:** it adds £50 of perceived value at ~zero extra cost to us, differentiates the build, and puts the product in front of every new owner from day one.
- **Execution:**
  1. Add a line item on the build quote/confirmation: "Includes PCTG System Optimizer Pro licence (£50 value) — pre-installed + first-boot tune-up included".
  2. Pre-install Optimizer Pro on every build before dispatch; run one tune-up pass so the machine ships optimised (that is the "just built + tuned" story).
  3. Update the pc-builder build/order flow (Build + SoftwareProduct models exist — a licence field/link on the confirmation page) — delegate to the Laravel agent when queued.
- **Copy for the quote block:** "Your new PC ships with PCTG System Optimizer Pro pre-installed and tuned — so it's fast out of the box, and you can keep it that way with one click."

## Play 2 — Standalone promo content (zero-budget social)

Hook: "Speed any PC up in 10 minutes" / "Your PC is slower than it should be. Here's the honest fix."
- **TikTok/IG Reels (9:16, photo-real):** 15-30s demo-style clips using the new photo-real advert pipeline — real PC, real before/after feel, no fictional cases.
- **Carousel (6 slides):** "5 signs your PC needs a tune-up" → solution → PRO features (accurately listed) → price → download CTA.
- **FB/X post (1-line + link):** "Just dropped a proper tune-up tool built for real PCs. £30 Standard / £50 PRO — download direct."
- **Posting plan:** 2x standalone posts/week in the first fortnight; always link to the download page (never a dead end).

## Play 3 — Cross-sell after local service/repair jobs

- **Rule:** every repair/upgrade/tune-up visit ends with one sentence: "I've got a proper PC tune-up tool — want a licence on it? £30 standard, £50 PRO, and I'll set it up before I go."
- **Script for the visit:** neutral, helpful, not pushy. Offer to demonstrate first; licence is sold by results, not pressure.
- Keep a printed/WhatsApp one-liner ready (digi card or PDF flyer).

## Play 4 — Affiliate / creator angle (free keys, not cash)

- Offer **free PRO licences** to small UK PC/tech creators (200-5k subs) in exchange for honest coverage — no money changes hands.
- 5 named targets: local Bristol tech YouTubers, small UK PC-repair channels, productivity/desk-setup creators on TikTok.
- Track: licences gifted → content produced → downloads/mentions. Log in partnerships pipeline (`channel: affiliate`).

## Play 5 — Pipeline & webstore placement

- Link the download page from: pctechguyonline.com (nav/footer), pc-builder software tab (SoftwareProduct model exists), every quote email, every auto-send outreach message (WhatsApp/outreach API).
- Add as a **SoftwareProduct** in the pc-builder admin (Filament admin now live with the SoftwareProduct resource) — name, £30/£50 pricing, download URL, honest description.

## Play 6 — Warm-lead blast

- Existing leads.csv / outreach pipeline: one quick "PC keeps getting slower?" value message to warm leads with the download link + build-bundle note.
- Use the workforce outreach-send job to stage it — nothing pushy, value-first.

---

## First-fortnight tick list (do now)

- [ ] Add the FREE-PRO-with-build line to the build quote confirmation (pc-builder SoftwareProduct link)
- [ ] Create 3 promo assets: 1x video script, 1x carousel copy, 3x post copy — via advert pipeline (photo-real)
- [ ] Push standalone posts (2x/wk) using the Brand Kit retail vertical (taglines/hashtags now populated)
- [ ] Add local-service cross-sell one-liner to the services flyer/scenario
- [ ] Stock 5 free PRO keys for creator outreach; file under partnerships affiliate
- [ ] Link download page from the main site footer + pc-builder software tab

## Metrics

- Licences sold (count + £), downloads (owner portal counter `pcBuilderDownloads`), creator coverage produced, cross-sell conversion on service jobs.
- North Star: 10 paid licences / month once the build bundle + posts are live.

---

## Notes / caveats

- Keep PCPitstop Optimizer completely separate (mandate) — nothing here refers to it.
- Feature claims only: list features that actually exist in the shipped app (verified from the app code before any campaign copy ships).
- Pricing stays £30 / £50 + add-ons; discounts only as bundle value-add, never invented discounts.