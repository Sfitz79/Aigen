# 99 · Send Cheatsheet — OEM Partnership Sprint

**Scope:** the 8 OEM/component targets. **Total:** 8 applications. **Prep status:** all `send-ready`.
**Rule:** nobody claims a partnership before approval · every send is logged in `.local/partnerships.json`.

---

## Send order (priority)

| # | Partner | File | Where to send | Status after send | Expected turnaround |
|---|---|---|---|---|---|
| 1 | **Intel** (fastest win) | `01-intel-partner-alliance.md` | IPA portal → Join Now (use `info@pctechguyonline.com`) | `sent` | **~3 business days** review; accept T&C within 45 days |
| 2 | **Corsair** (Ambassador CLOSED — use Business Channel) | `04-corsair-ambassador.md` | `corsair.com/uk/en/s/business-channel-partners-and-resellers` → "Become a Partner" | `sent` | Not stated — follow up ~5 business days |
| 3 | **NZXT** (exact fit) | `05-nzxt-system-partner.md` | `nzxt.com/pages/system-partner-program` + `marketing@nzxt.com` | `sent` | Not stated — follow up ~5 business days |
| 4 | **MSI** | `07-msi-partner-portal.md` | `partner.msi.com` + email `ukdps@msi.com` (ask for Powered-by-MSI SI criteria too) | `sent` | Not stated — follow up ~5 business days |
| 5 | **ASUS** | `06-asus-partner-alliance.md` | Awin sign-up → search "ASUS" (merchant 31828); product loans via affiliate manager | `sent` | Awin fast; partner loans not stated |
| 6 | **AMD** | `02-amd-partner-network.md` | `amd.com/en/partner/partner-network.html` → self-registration → NDA | `sent` | Not stated — follow up ~5 business days |
| 7 | **NVIDIA** | `03-nvidia-select-builder.md` | `nvidia.com/en-us/about-nvidia/partners/` self-registration + EMEA channel | `sent` | Not stated — follow up ~5 business days |
| 8 | **Gigabyte** (relationship-led) | `08-gigabyte-aorus.md` | UK distributors (CCL/Box/eBuyer) + Gigabyte UK channel via LinkedIn | `sent` | Not stated — slowest, pace humanly |

---

## Quick paste — the shared company facts (copy once, paste into every portal)

```
Company name:     pctechguyonline.com (trading as PCTechGuy)
Business type:    Sole trader — custom system manufacturer / system integrator
Role:             System manufacturer / custom PC builder (reseller)
Website:          https://www.pctechguyonline.com
Markets:          UK — consumer gaming + productivity (B2B via Crimson OS workstations)
Contact name:     Simon
Contact email:    info@pctechguyonline.com
Socials:          TikTok · Instagram · Facebook · X · Threads · YouTube
AI tools:         AI PC configurator at pctechguy.app (physically buildable, UK-priced builds)
```

**About (2–3 sentence boilerplate for text boxes):**

> PCTechGuy is a UK custom PC builder specialising in gaming and productivity systems. Every machine
> is built to order, burn-tested and quality-checked in the UK, and we hold a 100% 5-star customer
> rating on every build that's gone out, backed by a 2-year warranty. We produce build showcases,
> buyer guides and photo-real PC adverts across TikTok, Instagram, Facebook, X, Threads and YouTube,
> and run an AI PC configurator (pctechguy.app) that recommends physically buildable builds at any
> budget.

## Per-programme paste (what to change in the boilerplate)

| Programme | One-line pitch tweak | CTA |
|---|---|---|
| Intel | "A core part of our recommended range uses Intel platforms such as Core Ultra 5 225F LGA1851 systems." | "Accept the application; we'll confirm T&C within 45 days." |
| Corsair | "Corsair parts — PSUs, memory, cooling, peripherals — are in nearly every build we quote." | "Point us to channel partner onboarding steps + deal registration criteria." |
| NZXT | "Since NZXT moved to partner-only EU sales we'd love to be one of your UK System Partners." | "Please consider us for Powered-by-NZXT in the UK." |
| MSI | "MSI GPUs and motherboards appear in many of our recommended builds." | "Portal access + the Powered-by-MSI Essential criteria, please." |
| ASUS | "We run ROG STRIX boards in high-budget builds; product loans would power review content." | "Product-loan consideration + affiliate onboarding, please." |
| AMD | "Ryzen-based custom gaming PCs and Crimson OS B2B workstations." | "APN portal access + Partner Rewards enrolment, please." |
| NVIDIA | "We assemble complete systems around GeForce cards (RTX 40/50 series)." | "Select Builder enrolment + badge usage terms, please." |
| Gigabyte | "Gigabyte boards (A520M, B860-I) sit in our top-seller quotes." | "Distributor co-op + UK channel intro, please." |

---

## After you send (every application)

1. Use the Studio > Partnerships panel, or update `.local/partnerships.json` for that `id`:
   `status: "sent"` (the pipeline auto-increments `outreachCount`).
2. File the press pack (`00-prESS-PACK-ONEPAGER.md`) wherever an attachment/notes box is allowed.
3. **One CTA per application** — already baked into every body.
4. No reply after **5 business days** → **one polite follow-up** on the same thread, then leave it.
5. On any reply → set `status: "replied"`, file the outcome in `docs/genie-session.md`.

---

## Send-time checklist (already built into the 8 files)

- [ ] Programme URL still live (partner pages move — verify each before sending).
- [ ] Programme tier is correct for that partner (free Partner vs paid reseller vs ambassador vs
      affiliate — they are kept separate by design).
- [ ] Signature block included on email submissions.
- [ ] No invented stats; all claims traceable to brand context.
- [ ] Press pack attached where allowed.
- [ ] Logical next step = the packs are reference-only; actual portal/email sends are handled
      manually by the owner. **Nothing in this pack is auto-sent.**

---

*Updated 09 Sep 2026 (Corsair Ambassador → Business Channel route; quick-paste field block added).*
*Maintained by the Marketing Genie. Programme details: `docs/oem-partnerships-plan.md` and `docs/oem-partnership-applications.md`.*