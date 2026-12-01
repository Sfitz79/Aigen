# Product Control â€” QC & Engineering Dashboard
Updated: 23/10/2026, 18:50:35

| Product | Stack | Status | Structure | Features |
|---|---|---|---|---|
| Aigen Studio | nextjs | ISSUES | 40 modules | 145 |
| AI Builder (pctechguy.app) | laravel | PASS | 40 modules | 83 |
| PCTG System Optimizer Pro / Crimson Core | electron-react | ISSUES | 8 modules | 0 |
| Crimson OS (landing/advert) | static | PASS | 4 modules | 1 |
| PCTG Optimizer (charity) | node-stub | PASS | 10 modules | 0 |

## Detail
### Aigen Studio â€” ISSUES
- ok reachable-from-here: C:\Users\simon\OneDrive\PCTECHGUY\aigen
- ok root-exists: C:\Users\simon\OneDrive\PCTECHGUY\aigen
- ok entry-files: package.json, next.config.mjs, server.js
- FAIL json-valid: 27/27 scanned, 1 broken: public/content/web-intelligence.json
- ok syntax: 80 file(s) checked, 0 failed
- ok structure: 203 top-level module(s)
- ok features: 145 feature(s) inventoried
- ok git: 9 changed file(s)
  - src/app (154)
  - src/components (51)
  - src/data (0)
  - src/lib (109)
  - src/proxy.js (1)
  - src/theme (1)
  - scripts/activate-neon.ps1 (1)
  - scripts/add-groq-fallback.ps1 (1)
  - scripts/apply-esm-fix.cjs (1)
  - scripts/audit-commented-imports.mjs (1)
  - scripts/audit-dead-features.mjs (1)
  - scripts/audit-e2e.mjs (1)
  - scripts/audit-live-panels.mjs (1)
  - scripts/audit-live-post.mjs (1)
  - scripts/audit-methods.mjs (1)
  - scripts/audit-panel-data.mjs (1)
  - scripts/audit-silent-failures.mjs (1)
  - scripts/audit-tabs.mjs (1)
  - scripts/backups (0)
  - scripts/build-aigen.ps1 (1)

### AI Builder (pctechguy.app) â€” PASS
- ok reachable-from-here: C:/Users/simon/WebstormProjects/pc-builder
- ok root-exists: C:/Users/simon/WebstormProjects/pc-builder
- ok entry-files: composer.json, artisan, routes/web.php
- ok json-valid: 2/2 scanned, 0 broken
- ok syntax: 60 file(s) checked, 0 failed
- ok artisan-boot: app boots: Laravel Framework 12.65.0
- ok structure: 63 top-level module(s)
- ok features: 83 feature(s) inventoried
- ok git: 38 changed file(s)
  - app/Actions (6)
  - app/Console (10)
  - app/Database (1)
  - app/Filament (30)
  - app/Http (15)
  - app/Models (16)
  - app/Observers (1)
  - app/Providers (4)
  - app/Services (43)
  - app/Support (1)
  - app/View (2)
  - routes/api.php (1)
  - routes/console.php (1)
  - routes/web.php (1)
  - resources/views/api (2)
  - resources/views/auth (7)
  - resources/views/builder (17)
  - resources/views/business (1)
  - resources/views/components (62)
  - resources/views/dashboard.blade.php (1)

### PCTG System Optimizer Pro / Crimson Core â€” ISSUES
- ok reachable-from-here: C:/Users/simon/WebstormProjects/pctg-system optimizer
- ok root-exists: C:/Users/simon/WebstormProjects/pctg-system optimizer
- FAIL entry-files: missing: index.html
- ok json-valid: 0/0 scanned, 0 broken
- ok syntax: 5 file(s) checked, 0 failed
- ok structure: 8 top-level module(s)
- ok features: 0 feature(s) inventoried
- ok git: 10 changed file(s)
  - pctg-optimizer/app/index.html (1)
  - pctg-optimizer/app/logo.png (1)
  - pctg-optimizer/app/renderer.js (1)
  - pctg-optimizer/app/style.css (1)
  - pctg-optimizer/app/three.min.js (1)
  - src/licence-core.js (1)
  - src/licence-store.js (1)
  - src/worker.js (1)

### Crimson OS (landing/advert) â€” PASS
- ok reachable-from-here: C:/Users/simon/WebstormProjects/crimsoncore-os-advert
- ok root-exists: C:/Users/simon/WebstormProjects/crimsoncore-os-advert
- ok entry-files: public/index.html
- ok json-valid: 0/0 scanned, 0 broken
- ok syntax: 1 file(s) checked, 0 failed
- ok structure: 4 top-level module(s)
- ok features: 1 feature(s) inventoried
- ok git: not a git repo
  - public/app.js (1)
  - public/assets (0)
  - public/index.html (1)
  - public/styles.css (1)

### PCTG Optimizer (charity) â€” PASS
- ok reachable-from-here: C:/Users/simon/WebstormProjects/pcpitstop-system optimizer
- ok root-exists: C:/Users/simon/WebstormProjects/pcpitstop-system optimizer
- ok entry-files: package.json, index.js
- ok json-valid: 12/12 scanned, 0 broken
- ok syntax: 5 file(s) checked, 0 failed
- ok structure: 10 top-level module(s)
- ok features: 0 feature(s) inventoried
- ok git: 26 changed file(s)
  - ./.env.local (1)
  - ./.gitignore (1)
  - ./.vercelignore (1)
  - ./api (1)
  - ./index.js (1)
  - ./package-lock.json (1)
  - ./package.json (1)
  - ./pcpitstop-optimizer (12)
  - ./vercel.json (1)
  - ./web (4)

## Engineer log

- 2026-10-06T17:50:14.772Z Â· optimizer Â· 0cdef71ecd Â· skipped: Develop a Software Uninstaller/Remover â€” rolled back: content exists after </html> (patch likely appended outside the document)
- 2026-10-06T17:28:50.897Z Â· aigen Â· c3af92cd66 Â· skipped: Streamline advert pipeline for multi-platform publishing â€” Refused: block references undeclared identifier "Multi" (would throw at runtime). Declare it inside the block or use an existing symbol.
- 2026-10-06T17:25:43.511Z Â· optimizer Â· da9b8b699b Â· skipped: Introduce a Startup Program Manager/Optimizer â€” rolled back: content exists after </html> (patch likely appended outside the document)
- 2026-09-29T10:57:16.532Z Â· aigen Â· 1939f12f12 Â· skipped: Incorporate Popular Business Applications â€” Refused: block references undeclared identifier "This" (would throw at runtime). Declare it inside the block or use an existing symbol.
- 2026-09-29T07:58:20.141Z Â· optimizer Â· da9b8b699b Â· skipped: Introduce a Startup Program Manager/Optimizer â€” Refused: patch block too large for safe auto-apply
- 2026-09-29T06:34:30.602Z Â· aigen Â· 506027c085 Â· skipped: Enhance User Interface for Accessibility â€” gemini failed (Gemini quota in cooldown (5m left) — using Ollama.); Ollama fallback also failed: fetch failed
- 2026-09-29T02:28:12.323Z Â· aigen Â· 23ab36df87 Â· skipped: Improve user interface â€” rolled back: next build failed — ▲ Next.js 16.3.4 (Turbopack)
- Environments: .env.local
✓ Running next.config.mjs took 26ms

  Creating an optimized production build ...
✓ Compiled successfull
- 2026-09-28T22:19:15.547Z Â· aigen Â· 7c884b8d60 Â· skipped: Improve User Interface Design for Accessibility â€” Refused: block references undeclared identifier "This" (would throw at runtime). Declare it inside the block or use an existing symbol.
- 2026-09-28T17:38:33.122Z Â· aigen Â· 1afa25b627 Â· skipped: Universal PC Peripheral Manager â€” rolled back: next build failed — ▲ Next.js 16.3.4 (Turbopack)
- Environments: .env.local
✓ Running next.config.mjs took 26ms

  Creating an optimized production build ...
✓ Compiled successfull
- 2026-09-28T13:11:31.805Z Â· aigen Â· 8afd390d9c Â· skipped: Improve AI-driven compatibility checking â€” rolled back: next build failed — ▲ Next.js 16.3.4 (Turbopack)
- Environments: .env.local
✓ Running next.config.mjs took 28ms

  Creating an optimized production build ...
✓ Compiled successfull