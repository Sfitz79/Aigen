# PCTECHGUYONLINE Shopify theme

This custom Shopify Online Store 2.0 theme carries the **PCTECHGUYONLINE | THE GAMERS EDGE™** premium direction across the homepage, collections, product pages, search, cart and content pages. It is built around Shopify's real products, variants, prices, media, menus, pages and policies; it does not invent stock, specifications, reviews, prices, finance or delivery promises.

## Preview theme

The theme was uploaded to `pctechguyonline.myshopify.com` as the unpublished theme **PCTG | The Gamers Edge Preview** (theme ID `211738329479`). The live Horizon theme was not changed. Shopify storefront password protection redirects the public preview URL to `/password`; preview it from the Shopify admin theme editor while signed in. Do not publish this theme until the owner has reviewed the preview and completed the catalogue and store setup.

## Catalogue filters and categories

The collection template renders Shopify Search & Discovery filters (including price, stock and any merchant-configured product filters), sort order, and active-filter reset links. Configure additional filters in Shopify Search & Discovery; the theme renders the filter groups Shopify exposes. Category links use published Shopify collections and product types. Business PCs, monitors, peripherals and streaming devices are labelled as coming soon when there is no published collection inventory. Non-PCTechGuyOnline products identified as PC systems are excluded from collection cards; other supplier hardware remains eligible.

## Complete the catalogue before launch

1. Create and review each Shopify product with its exact title, SKU, full component configuration, approved GBP price, current availability and original product photographs. The draft CRIMSON NOVA 5070 Ti copy included placeholder CPU, memory, storage and price; do not turn those placeholders into a purchasable listing.
2. Write unique product descriptions and SEO title/meta description from the confirmed product data. Product structured data, canonical links and the meta description are rendered from Shopify's product fields.
3. Create the collections intended for the homepage, then select them in the theme editor under **Choose your platform** and **Signature collection**. Add each collection to the Shopify navigation menu.
4. Upload the approved store logo in Theme settings. Configure the navigation, footer links, legal policies, contact address, shipping, tax and payment settings in Shopify admin.
5. Inspect desktop and mobile layouts, product variants, cart, checkout, policies and SEO in the preview theme. Publishing is a separate, explicit Shopify admin action.

Product draft creation remains separate from the theme upload and requires an installed Shopify Admin API app with `write_products`. The local CLI login used here can create preview themes but does not grant product API access. The supplied `D:\shopify.txt` contains Storefront/app credentials, not a working Admin API product-write token, so this theme upload created no products and changed no live catalogue records.
