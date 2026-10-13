# Marketplace Channels — FB/IG Shop, TikTok Shop UK, eBay — verified 2026-10-13

## VERDICTS
| Channel | Verdict | Reason |
|---|---|---|
| Facebook / Instagram Shop | VIABLE NOW — advert + discovery only | Meta removed in-app checkout globally Sept 2025. Catalogue that sends traffic to pctechguy.app. Zero commission, zero order handling. |
| TikTok Shop UK | VIABLE AFTER two things | Open to sole traders, but 4-business-day delivery SLA vs our build-to-order model, and a domestic-inventory requirement we cannot meet without stock. |
| eBay | VIABLE NOW — best fit | Sole trader first-class. Dispatch up to 40 business days. Fees banded in our favour (6.9% to £1,000 then 3%). |

## THE CRITICAL LEGAL FINDING — our bespoke assumption is probably wrong
CCR 2013 reg 28(1)(b) exempts "goods made to the consumer's specifications". BUT the
Department for Business guidance names a **COMPUTER as the example of something assembled
after order that is NOT bespoke** — because we choose from a standard published range.

Our configurator assembles from a ~2,700-row catalogue of standard components. A PCTG
configured build is therefore probably NOT protected by reg 28(1)(b), and the **14-day
cancellation right likely applies**.

Consequences: we cannot rely on the bespoke exemption as our default returns position, and
an enforceable production cut-off must be a CONTRACTUAL term the buyer actively accepts at
checkout, not a reg 28(1)(b) claim. **LEGAL DRAFTING — go to a solicitor, do not self-serve.**

A PRE-BUILT tier (we pick the parts) is the strongest position, because there is no
"consumer's specification" argument at all.

## KEY FACTS
- **Facebook/IG Shop**: Meta discontinued payment processing Sept 2025 entirely. Requires a
  domain you own + Commerce eligibility review (weeks, "trustworthiness", no published
  threshold). Feed via Product Feed API — CSV/RSS from a URL we control. NO Shopify needed.
  We already have 2,700 rows with images and averaged prices = near-perfect feed source.
- **TikTok Shop UK**: sole trader explicitly supported. 9% commission (5% eligible
  Electronics) + £0.50/parcel. Requires: UK passport/driving licence + selfie, IBAN, tax ID,
  AND "store their inventory in the country of registration... accept all returns
  domestically" — we hold no stock. Deliver-by SLA is **4 business days** (NOT the 72 hours
  still quoted by UK 3PLs — stale). Funds freeze + £7–£15 late fees on breach.
  Made-to-Order product type: US has it, UK UNVERIFIED — check in Seller Centre.
- **eBay**: sole trader has its own document matrix (HMRC Self Assessment + last 2 years'
  returns + ID + BUSINESS bank account). MUST register as business ("make items in order to
  sell them"). Fees: FVF 6.9% to £1,000 then 3%, £0.40/order, 0.35% regulatory, +20% VAT on
  fees, £0.30/listing/month. Only business sellers may use APIs. ~6.4% all-in on a £2,000 build.
  Dispatch up to **40 business days** — fits our cycle natively.
  Official eBay MCP is **GET-ONLY in production** — it cannot push a catalogue. Use the
  Inventory API (sell.inventory + sell.account).

## LISTING REALITY
A configured-to-order PC is NOT a SKU — one price, one availability, one link. None of the
three can list "your PC". List **6–12 fixed, price-locked pre-built tiers** with full BOM in
the description and a link back to pctechguy.app for bespoke work. We already have the
marketing names (Stormbyte, Frostbyte Mini XT, Arctic Ghost).

eBay item specifics for Desktops: Brand and Type REQUIRED. Processor, RAM Size, GPU, Storage
Type, Hard Drive Capacity, OS are recommended — we already hold all of them.

**Margin warning**: eBay prices are per-offer, not a formula. Averaged component prices drift,
so listings must be re-pushed daily or we quote stale prices and eat the difference.

## FIRST MOVE
30 minutes: open a browser, sign in to eBay, confirm whether a PCTechGuyOnline seller account
and store actually exist and what is on it (eBay blocks automated access — UNVERIFIED by
this research). Confirm VAT registration (£90k threshold — we are almost certainly over) and
that the eBay bank account is a BUSINESS account in our trading name.

Then build the Meta product feed — £0, £0 commission, and its eligibility review takes WEEKS,
so submitting it today is the highest-leverage free action available.

Do NOT open TikTok Shop yet.
