# PC Builder supplier catalogue import checkpoint

Updated: 2026-10-30T22:03:06.660968Z

## User authorisation and intended result
The user explicitly requested: "add the new products to catalouge with imagaes" and then "add the task to genie state incase usage runs out and i can continue with ollama". Continue the import, do not merely rerun supplier offer matching. Relevant PC builder categories are cpu, motherboard, gpu, ram, storage, psu, case, cooler. Laptops, phones, printer supplies and unsupported accessories are not PC builder components. Keep evidence-based prices, exact product identities and real product photographs. Never invent specs/CL/VRAM or use AI-generated substitute photos. Do not delete/deactivate existing catalogue products.

## Current state (unfinished)
- NO new product records have been inserted into production by this import task yet. NO images have been downloaded by the new enrichment script yet. Datasheets/image references are being gathered.
- Production read-only feed comparison confirmed 82 distinct matched existing products / 2,703 active components: FiveTech 16 usable offers, Caseking 39, Westcoast 45. Local configured catalogue differs: 93 / 2,708. Use production explicitly; never assume local SQLite is live.
- Private inventory: `C:\Users\simon\WebstormProjects\pc-builder\storage\app\private\supplier-import\inventory.json` contains existing production components (including inactive for duplicate detection) and all priced, new-condition, in-stock supplier offers.
- Candidate manifest: `C:\Users\simon\WebstormProjects\pc-builder\storage\app\private\supplier-import\candidates.json` contains 1,310 preliminary unique candidates: case 329, cooler 199, psu 200, ram 45, storage 104, gpu 43, cpu 94, motherboard 296. These are NOT approved publishable products. Still apply modern-platform floor, real category checks (not external SSDs/accessories), exact identity, stock/date and image checks. Examples include sub-650W PSUs and old GPUs, so do not blindly publish the manifest.
- Datasheet cache: `C:\Users\simon\WebstormProjects\pc-builder\storage\app\private\supplier-import\details`. At checkpoint: 1310 candidates checked, 611 exact datasheets available. Other responses include Full Icecat access forbidden, not found, and timeouts. The cache makes reruns resumable.
- Datasheet fetch completed successfully: 1,310 checked, 611 exact datasheets available, 699 unavailable (restricted, missing or unresolved). Command: node `C:\Users\simon\OneDrive\Documents\ChatGPT\PCTG\enrich-supplier-products.mjs`. It resumes its cache; do not rerun thinking an unavailable restricted product is now verified. NODE_OPTIONS=--use-system-ca is needed for Node's trusted certificate chain in this environment.
- The enrichment script uses Open Icecat's documented public Open account; it MUST NOT bypass 403/full-account restrictions. It verifies returned GTIN or MPN before accepting a sheet. Cache includes GeneralInfo, FeaturesGroups, Image, Gallery. Supplier raw feeds contain no image URLs. Open Icecat covers only some brands.
- Caseking public exact-id pages such as https://www.caseking.de/en/GEKL-084.html return HTTP 403 via ordinary fetch. Do not call this an image match. Existing PcppPriceService/ComponentImageService and Byparr may provide a supported browser fetch fallback. Test real POST /v1 and read solution.response. Never bypass access restrictions or fabricate URLs.

## Files created/modified during preparation
- Builder `app/Services/SupplierFeedService.php` now preserves `brand`, `product_type`, `supplier_product_id` in its private normalized offer rows. Existing price/stock parsing otherwise preserved. This change has NOT been deployed yet; tests still need running.
- `C:\Users\simon\OneDrive\Documents\ChatGPT\PCTG\prepare-supplier-import.php` bootstraps Laravel using production.neon environment, exports production component identities and normalized in-stock feed rows; it does not change DB records.
- `C:\Users\simon\OneDrive\Documents\ChatGPT\PCTG\enrich-supplier-products.mjs` filters/deduplicates candidates and fetches exact Open Icecat datasheets (three network workers, no agent delegation), resumes cache. --prepare-only only builds manifest.
- `C:\Users\simon\OneDrive\Documents\ChatGPT\PCTG\extend-supplier-reader.py` was a one-time patch script; DO NOT rerun (asserts old marker).
- `C:\Users\simon\OneDrive\Documents\ChatGPT\PCTG\inspect-feed-products.py` source workbook/CSV inspection script (not needed for normal continuation).
- Feeds are under builder `Price Feeds`: b2b_ftp_price3_new.csv (Caseking), PCT700STOCK.csv (Westcoast; cp1252 text), New Fivetech Price List 27-Oct-2026.xlsx. PCT700STOCK.ZIP is a duplicate archive, not a fourth feed. Raw feed files and trade costs must stay private and out of Git/deployment uploads.

## Remaining work in order
1. Inspect completed candidate cache and classify exact-sheet products against real product category, not names alone. Build complete specs from verified features: RAM type/capacity/speed/CL, GPU chipset/VRAM, CPU socket/TDP, motherboard chipset/form factor/RAM type, PSU wattage, storage capacity/interface/internal form factor, case supported board formats/clearances, cooler socket support. Preserve provenance privately/nested rather than leaking supplier costs into public specs.
2. Resolve real product images. Open Icecat documentation says download assets and serve from own storage; do not hotlink its file links. Download supported exact images to public/img/components or another established durable path, validate MIME/dimensions/content, record source. Use exact MPN/GTIN/manufacturer for any manufacturer/retailer fallback; do not use generic family pictures for uncertain variants. Stage uncertain/unavailable products for review rather than publish incomplete promises.
3. Implement a repeatable idempotent dry-run/apply importer with exact GTIN/MPN checks against ALL existing products including inactive. Prevent duplicate products across suppliers and across re-runs; do not reactivate existing intentionally inactive products. Back up inserted IDs and payloads so additions can be undone without touching old records. Manufacturer and category relations must be valid.
4. Prices: feed trade prices exclude VAT; existing SupplierFeedService.price = net*1.2. Inbound supplier delivery is GBP10 incl VAT per supplier order; existing SupplierSourcingService consolidates a full build across three suppliers. Read BuildPricingService and docs/supplier-price-feeds.md before writing fallback price or snapshots; do not double-count delivery or expose net trade cost. Supplier offers expire in 7 days. Existing retail fallback is preserved for existing products. Decide safe supplier-only freshness behaviour before activating new rows.
5. Verify proposed products with CatalogueGate::rejectReason (CPU allowed floor, non-entry boards, DDR4>=3200, PSU>=650W), SystemAssembler, compatibility checks. Dry-run report first, then apply to PRODUCTION (Neon) within user's authorisation. Product model fillable does not include mpn; setAttribute/forceFill or appropriate explicit query is needed for that dedicated column.
6. Refresh private production supplier snapshot after new IDs exist: php artisan --env=production.neon prices:ingest-suppliers --write --database. Run read-only first. Do not mistake this existing offer importer for a new product creator.
7. Meaningful identity/import/spec/price tests, build/template checks; deploy code/static images and verify actual customer paths /builder/catalog and /builder at phone/desktop. Ensure each activated new product appears with its correct image/specs and selector-only part price. Recheck live both apex and www domains after release.
8. Update Genie state and this checkpoint with exact added/live/deferred counts and evidence. Do not mark complete until import and images are genuinely verified.

## Already completed earlier in this chat
- Full component name/spec wrapping, separate stored GPU/RAM details, hover/click/keyboard product-image zoom, individual prices only in selector; selected cards/system summary retain system totals. Deployed and verified 360/768/1440px on pctechguy.app and www.pctechguy.app. Latest successful deployment: https://pc-builder-kn6vgsxas-pctg.vercel.app (dpl_Abd1HUMZeGT15xjuYsriQcUKi7pf), project pctg/pc-builder. This is before supplier metadata addition above.
- Vercel CLI needs NODE_OPTIONS=--use-system-ca. Production staging was vercel deploy --prod --skip-domain --yes, then vercel promote EXACT_URL --yes. The apex/www showed old content before promote, current after; check actual content, not just HTTP200.
- No separate latency fields existed in any of the 285 live RAM records checked; UI honestly says CL not listed where neither name nor specs carries it. New exact datasheets can improve new imports.
- Existing checkout has many unrelated user changes/untracked supplier work. Preserve them; do not reset or discard. Native Git may need full C:/Program Files/Git/cmd/git.exe and approved external-workspace access.

### Importing Supplier Products

Run the command:

```
php artisan import:supplier-products
```

* Dry‑run by default – logs actions.
* Use `--force` to commit to the database.

Required environment variables for image downloads:
- `PUBLIC_BASE_URL`
- `COMFYUI_URL` (unused here but for future AI‑powered image processing)

Dependencies: Laravel 10, PHP 8.2, `vendor/laravel/framework`, Guzzle for external HTTP requests (if you replace `file_get_contents` with a client).

Thermalright Frozen Warframe SE LCD freezes to startup logo when launching game. TRCC, USBLCD, USBLCDNEW all run elevated, so desktop automation and Stop-Process from this helper are denied. Windows detects VID_0416&PID_5302 USBDISPLAY OK; AC USB selective suspend already disabled. TRCC shows CPU(%)>75 gamepad control; purpose/on-off not yet established. User manually ended TRCC.exe/USBLCD.exe/USBLCDNEW.exe and reopened TRCC; user CONFIRMED theme returned. Recovery proven, permanent fix unproven; next same-game launch still needs user observation. Do not claim pump failure or assume SignalRGB conflict. SignalRGB is also running, only a possible lead. Do not repeatedly attempt denied elevated process control.
