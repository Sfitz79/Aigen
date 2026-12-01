# WordPress/WooCommerce page audit - 30 November 2026

## Scope and method

Authenticated, read-first audit of `https://www.pctechguyonline.com` using the Genie WordPress connection and tools. No live page was edited, unpublished or published.

Evidence gathered:

- WordPress REST read of all 13 published pages with `context=edit`, including raw content, headings, images and metadata.
- WooCommerce REST read of 21 products.
- Live Shopify collection pages sorted by price ascending, checked 30 November 2026:
  - 1080p gaming PCs: 27 in stock, from **£1,160**.
  - 1440p gaming PCs: 27 in stock, from **£1,810**.
  - 4K gaming PCs: 27 in stock, from **£2,410**.
- Cross-check against `public/llms.txt`, `public/content/business-assets.json`, `docs/headcount-adoption-plan.md`, and independent Customer Experience and Legal/Risk reviews.
- Six review-only drafts created via the Genie `wordpress_draft_page` tool and then read back for verification.

## Drafts created for owner review

All six are **draft** and remain unpublished. They contain no fixed warranty term, no "Windows included" claim, no £150/£30/£50 fee breakdown, no perfect-review count, no fixed build-time promise and no estimated FPS figures.

| Page area | Draft ID | Link |
|---|---:|---|
| Home | 451 | https://www.pctechguyonline.com/?page_id=451 |
| About | 452 | https://www.pctechguyonline.com/?page_id=452 |
| Contact | 453 | https://www.pctechguyonline.com/?page_id=453 |
| Software | 454 | https://www.pctechguyonline.com/?page_id=454 |
| How much does a gaming PC cost in Bristol? | 455 | https://www.pctechguyonline.com/?page_id=455 |
| Shop | 456 | https://www.pctechguyonline.com/?page_id=456 |

Verification after creation: all six returned `status: draft`; ten banned claim patterns were checked and absent; the live published page IDs stayed exactly `[2, 100, 101, 102, 103, 104, 105, 110, 111, 112, 113, 232, 433]`.

## Blocking findings - do not publish current copy

1. **Warranty contradicts our own policy.** WordPress home/meta and the pricing page say "2-year warranty"; Shopify product pages say "two-year parts-and-labour warranty"; `public/llms.txt` says we do not publish a fixed multi-year whole-system warranty term. Customer Experience and Legal/Risk both veto unqualified "2-year warranty" copy. Needs one owner-approved source of truth before any page is published.

2. **Windows is described two ways.** WordPress home and pricing say Windows is included and the £30 cost is folded into the price. Shopify product pages linked from the WordPress Shop say Windows is not included. The software page is vague. This is a misdescription and Microsoft-licensing risk, not a wording nit.

3. **4K price on the pricing page is stale.** WordPress says "4K from £2,450"; the live 4K collection sorted by price starts at **£2,410**. 1080p (£1,160) and 1440p (£1,810) match the live collection.

4. **Commerce route is inconsistent.** The WordPress Shop says "the Shopify catalogue" and all shopping links go to Shopify, while all 21 WooCommerce products are `draft` and `outofstock`. Checkout and My Account have no meaningful on-page content via the WP API. Shopify must be treated as the live catalogue until the owner decides otherwise; do not claim the WordPress checkout is live.

## High-priority findings

5. **Sample Page is live.** Page 2 contains unrelated WordPress demo text and a stale temporary `mytemp.website` wp-admin link. Needs owner action to unpublish/delete or noindex; no copy fix is appropriate.

6. **SEO metadata repeats risky claims and casing is inconsistent.** Home and pricing meta descriptions repeat the fixed warranty and Windows claim. Several titles say "PcTechGuyOnline" rather than "PCTechGuyOnline". Buying guide, About, Contact, Software and Previous Builds have no explicit meta description, only generated text.

7. **Missing headings and image alt text.** Contact, Software, Checkout, My Account and Sample Page have no H1 in the page content. Home has 17 images, 14 without a usable alt attribute. Previous Builds has 193 images and no missing-alt detection, but the gallery relies on generic group labels.

8. **Unverifiable FPS figures.** The pricing page publishes estimated FPS ranges. Internal evidence records that frame-rate figures are not measured on the exact configuration. Remove them or publish measured results with game, version, settings, resolution, hardware and date.

9. **Perfect-review claim is brittle.** "23 of 23 five-star as of 28 November 2026" was accurate only at that snapshot and becomes false on the next non-five-star review. Use a live Trustpilot profile link after owner confirmation, with CMA/DMCC disclosure where relevant.

10. **Lead-time conflict.** WordPress says 7–10 days; `llms.txt` says dispatch is normally 3–5 working days from receipt of parts. Pick one statement and apply it everywhere.

11. **PcPitStop event is hardcoded.** The Services page advertises Thursday 3 December, 10:00–14:00 at Ambition House, BS11 0PZ. No corroborating source was found in local docs. `public/content/business-assets.json` says PcPitStop CIC is a separate organisation, not a trading name of PCTechGuyOnline. Confirm the date and relationship before this remains visible.

12. **PayPal Pay in 3 claim is unverified.** It appears on WordPress but could not be confirmed live at checkout. Name PayPal at checkout; name Pay in 3 only after live confirmation.

## Draft copy decisions applied

- Used only live-shop prices measured on 30 November 2026.
- Replaced fixed warranty language with "warranty cover is set out on the product page and applies to the supplied PC hardware".
- Used "assembled and tested in Bristol" only.
- Treated software licences, monitors, keyboards and mice as separate unless explicitly listed on a product page or quote.
- Replaced lead times with "contact us for the current estimate".
- Replaced perfect-review counts and FPS ranges with requests to check live sources or ask for advice.
- Removed the phrase "Shopify catalogue" and pointed to live collection pages.

## Owner decisions before publication

1. Canonical warranty wording, scope, return carriage, and whether lifetime remote support is a real obligation. Solicitor review before publishing binding terms.
2. Windows: included, optional paid, or not included; licence provenance and activation expectations.
3. Build, delivery and insurance fees: embedded, separate, or obsolete; reconcile with `llms.txt` and pricing configuration.
4. Canonical live catalogue and price refresh process: Shopify or WooCommerce.
5. Review counts and incentivisation disclosure; live Trustpilot profile URL.
6. Lead/dispatch promise and courier cut-offs.
7. FPS evidence or removal.
8. Pay in 3 availability at live checkout.
9. PcPitStop event date and separate-entity wording.
10. Sample Page removal/noindex.
11. Alt text for home images and H1s on thin pages.

Nothing in this audit published a page or changed a product.
