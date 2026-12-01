# Tools Improvement Plan — All Projects

Generated: 2026-09-04 | Source: RepoDir, GitHub, community research

---

## Project Overview

| Project | Stack | Purpose |
|---------|-------|---------|
| **aigen-studio** | Next.js 16, React 19, Tailwind 3 | AI content generation platform |
| **AI Builder (pc-builder)** | Laravel 12, Blade, Livewire, Alpine.js, Tailwind 3 | PC configurator & shop (pctechguy.app) |
| **CrimsonCore OS** | Static HTML/CSS/JS | Landing page for PC optimization platform |

---

## 1. AI Builder (pc-builder) — HIGH PRIORITY

The AI Builder is the revenue-generating product. These improvements directly impact sales and operations.

### 1.1 Filament PHP — Admin Panel (HIGH IMPACT)

**What:** Full-featured Laravel admin panel built on Livewire + Tailwind. 36M+ installs, MIT license.
**Why:** You currently manage components, orders, and software products through custom Blade views. Filament gives you a production-ready admin panel with:
- CRUD for Components, Categories, Orders, Builds, SoftwareProducts
- Dashboard widgets with real-time metrics (orders, revenue, build completions)
- Powerful filtering and search across large datasets
- Bulk operations (e.g., update prices, mark orders shipped)
- Form builder with validation
- Notification system
- Role-based access control (pairs with Spatie Permission)

**Effort:** 2-3 days to set up core resources
**Install:** `composer require filament/filament`

### 1.2 Laravel Octane + FrankenPHP — Performance (MEDIUM IMPACT)

**What:** Boots Laravel once, keeps it in memory, serves requests at speed.
**Why:** The builder loads a large component catalog on every request. Octane eliminates the ~20-30ms boot tax per request. FrankenPHP is the recommended server for 2026 (best p99 latency stability).
**Effort:** 1 day to set up, requires testing for memory leaks
**Install:** `composer require laravel/octane` then `php artisan octane:install` (choose FrankenPHP)
**Note:** Only worth it if boot time is a meaningful fraction of response time. Profile first.

### 1.3 Spatie Laravel-Permission — Roles & Permissions (MEDIUM IMPACT)

**What:** The standard Laravel roles/permissions package.
**Why:** You have Jetstream auth but no role system. When you add the admin panel (Filament), you'll need to distinguish between admins, staff, and customers. Spatie Permission gives you:
- Role-based middleware (`middleware('role:admin')`)
- Permission-based checks (`$user->can('manage_orders')`)
- Blade directives (`@role('admin') ... @endrole`)
- Teams support for multi-tenant scenarios

**Effort:** Half a day
**Install:** `composer require spatie/laravel-permission`

### 1.4 Price Comparison API Expansion (MEDIUM IMPACT)

**What:** The cporter202/API-mega-list has 903 SEO/price tools and 2,786 social media APIs.
**Why:** You already have BuyWhere, PriceAPI, and Apify scrapers. The mega-list can help you find:
- UK-specific price APIs (Scan, Overclockers, CCL)
- Historical price tracking APIs
- Price drop alert APIs

**Action:** Review `github.com/cporter202/API-mega-list` for UK PC component pricing APIs

### 1.5 Automated Sitemap Generation (LOW IMPACT)

**What:** Your sitemap.xml is manually maintained in `routes/web.php`.
**Why:** When you add new SEO pages (you have budget guides and game guides), you have to manually add them to the sitemap array. A package like `spatie/laravel-sitemap` auto-generates it from your routes.

**Effort:** Half a day
**Install:** `composer require spatie/laravel-sitemap`

---

## 2. CrimsonCore OS Landing Page — MEDIUM PRIORITY

### 2.1 Convert to Astro or Eleventy (HIGH IMPACT)

**What:** Static site generator for landing pages.
**Why:** The current page is hand-written HTML/CSS/JS. A static site generator gives you:
- Component-based architecture (reusable hero, feature card, pricing card components)
- Built-in image optimisation
- Automatic sitemap and RSS generation
- SEO meta tags per page
- Easy to add new landing pages (e.g., specific module pages)
- Smaller bundle sizes (Astro ships zero JS by default)

**Effort:** 1-2 days to migrate
**Recommendation:** Astro — it's the modern choice, supports any UI framework, and has excellent Tailwind integration.

### 2.2 Add Analytics Tracking (MEDIUM IMPACT)

**What:** Matomo or Plausible self-hosted analytics.
**Why:** The landing page has no analytics. You can't tell how many visitors, which sections they click, or where they drop off.
**Action:** Once the self-hosted Matomo is running, add the tracking snippet to the landing page.

### 2.3 Add Email Capture (MEDIUM IMPACT)

**What:** Convert visitors into subscribers.
**Why:** The page has a contact section but no email capture form. Adding a "Get notified when we launch" or "Download the whitepaper" form captures leads.
**Action:** Add a simple email form that posts to Listmonk (once deployed).

### 2.4 Add Open Graph & Twitter Cards (LOW IMPACT)

**What:** Social media preview cards.
**Why:** When someone shares the landing page on social media, there's no custom preview image or description. Adding OG tags with a custom preview image increases click-through rates.

---

## 3. Aigen Studio — MEDIUM PRIORITY

### 3.1 ReactUse — Utility Hooks Library (HIGH IMPACT)

**What:** 115+ React hooks for sensors, UI, state, browser APIs.
**Why:** Your app has 28 panels with lots of state management. ReactUse provides hooks you're probably reimplementing:
- `useLocalStorage` — persist panel state across sessions
- `useDebounce` — debounce search/filter inputs
- `useMediaQuery` — responsive panel layouts
- `useOnline` — detect connectivity for API calls
- `useInterval` — auto-refresh data panels

**Effort:** Half a day to install and start using
**Install:** `npm install @usehooks-ts`

### 3.2 TanStack Query — Data Fetching (MEDIUM IMPACT)

**What:** Powerful data fetching, caching, and state management for server state.
**Why:** Your 49 lib files make raw `fetch()` calls. TanStack Query gives you:
- Automatic caching (don't re-fetch the same data)
- Background refetching (keep data fresh)
- Loading/error states out of the box
- Optimistic updates
- Deduplication of identical requests

**Effort:** 2-3 days to refactor key data flows
**Install:** `npm install @tanstack/react-query`

### 3.3 Framer Motion — Animations (LOW IMPACT)

**What:** Production-ready animation library for React.
**Why:** The app uses Tailwind CSS animations (fadeIn, fadeInUp, scaleIn). Framer Motion gives you:
- Gesture animations (drag, hover, tap)
- Page transitions
- Layout animations (smooth reflow when panels resize)
- Scroll-triggered animations

**Effort:** 1 day to add to key interactions
**Install:** `npm install framer-motion`

### 3.4 Advertools — SEO Crawling (MEDIUM IMPACT)

**What:** Python library for SEO analysis, crawling, and SERP scraping.
**Why:** Your SEO panel (`seo.js`) has custom HTML parsing. Advertools provides:
- Full site crawling with structured output
- Sitemap analysis
- SERP scraping (Google, Bing)
- Structured data extraction
- Robots.txt analysis

**Effort:** 1-2 days to integrate
**Install:** `pip install advertools`

---

## 4. Self-Hosted Stack (Already Prepared)

Already configured in `deployment/self-hosted/docker-compose.yml`:

| Tool | Purpose | Status |
|------|---------|--------|
| Matomo | Analytics | Ready to deploy |
| Listmonk | Newsletter | Ready to deploy |
| Activepieces | Workflow automation | Ready to deploy |
| Mixpost | Social media | Ready to deploy |
| LinkStack | Link-in-bio | Ready to deploy |

**Next step:** Start Docker Desktop → `cd deployment/self-hosted` → edit .env passwords → `docker compose up -d`

---

## 5. Cross-Project Tools

### 5.1 cporter202/API-mega-list

**What:** 10,498 Apify-hosted APIs across 18 categories.
**Useful for:**
- `seo-tools-apis` (903) — keyword research, ranking checks
- `social-media-apis` (2,786) — Twitter, Facebook, LinkedIn APIs
- `marketing-apis` (290) — campaign management, analytics
- `mcp-servers-apis` (289) — MCP servers for agent integration

### 5.2 cporter202/scraping-apis-for-devs

**What:** 2,622 scraping APIs across 17 categories.
**Useful for:**
- UK PC component price monitoring
- Competitor product tracking
- Social media content scraping

---

## Priority Matrix

| Priority | Tool | Project | Effort | Impact |
|----------|------|---------|--------|--------|
| 🔴 HIGH | Filament PHP | AI Builder | 2-3 days | Admin panel, CRUD, dashboard |
| 🔴 HIGH | ReactUse | Aigen Studio | 0.5 day | 115+ utility hooks |
| 🔴 HIGH | Astro migration | CrimsonCore | 1-2 days | Modern landing page |
| 🟡 MEDIUM | Spatie Permission | AI Builder | 0.5 day | Role-based access |
| 🟡 MEDIUM | Laravel Octane | AI Builder | 1 day | Performance boost |
| 🟡 MEDIUM | TanStack Query | Aigen Studio | 2-3 days | Data fetching |
| 🟡 MEDIUM | Advertools | Aigen Studio | 1-2 days | SEO crawling |
| 🟡 MEDIUM | Email capture | CrimsonCore | 0.5 day | Lead generation |
| 🟢 LOW | Auto sitemap | AI Builder | 0.5 day | SEO maintenance |
| 🟢 LOW | Framer Motion | Aigen Studio | 1 day | Animations |
| 🟢 LOW | OG tags | CrimsonCore | 0.5 day | Social previews |

---

## Installation Commands

### AI Builder
```bash
cd C:\Users\simon\WebstormProjects\pc-builder
composer require filament/filament
composer require spatie/laravel-permission
composer require laravel/octane  # optional — profile first
composer require spatie/laravel-sitemap
```

### Aigen Studio
```bash
cd C:\Users\simon\OneDrive\PCTECHGUY\aigen
npm install @usehooks-ts
npm install @tanstack/react-query  # optional — refactor data flows
npm install framer-motion  # optional — add animations
pip install advertools  # Python SEO tools
```

### CrimsonCore OS
```bash
# New Astro project
cd C:\Users\simon\WebstormProjects
npm create astro@latest crimsoncore-os -- --template minimal
# Then migrate the existing HTML/CSS/JS content into Astro components
```
