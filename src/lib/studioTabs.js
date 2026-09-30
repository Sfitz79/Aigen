/**
 * The set of studio tabs that actually exist.
 *
 * WHY THIS FILE EXISTS
 * --------------------
 * src/app/[tab]/page.js used to do:
 *
 *     const Panel = PANEL_REGISTRY[tab] || PANEL_REGISTRY.home;
 *     const tabLabel = TAB_LABELS[tab] || 'Studio workspace';
 *
 * so ANY string in the URL rendered the Home dashboard with HTTP 200. That was
 * measured live: /definitely-not-a-tab returned 200 and the full 39,956-byte
 * studio shell, byte-for-byte indistinguishable in structure from a real tab.
 * A stale or mistyped link looked like a working page, the accessible name said
 * "Studio workspace" while the content was Home, and every crawler counted it as
 * a valid page. Unknown silently meant permitted.
 *
 * WHY A DUPLICATE LIST RATHER THAN AN IMPORT
 * -------------------------------------------
 * PANEL_REGISTRY uses dynamic(() => import(...), { ssr: false }), which cannot
 * be imported into a Server Component, and constants.js is marked 'use client',
 * so its exports become client references and cannot be read on the server.
 * Neither source is reachable from the server component that has to decide
 * whether to 404.
 *
 * This list is therefore a copy - and a copy is exactly the sort of thing that
 * rots. scripts/check.mjs asserts it is EXACTLY equal to both PANEL_REGISTRY's
 * keys and the TABS nav ids, so the next person to add a panel is forced to add
 * it here or the check fails. Measured 2026-09-30: all three sets are identical
 * at 42 entries.
 */
export const STUDIO_TAB_IDS = [
  'genie',
  'home',
  'hub',
  'market',
  'brain',
  'advert',
  'marketing',
  'build',
  'poster',
  'image',
  'editImage',
  'video',
  'audio',
  'custom',
  'social',
  'content',
  'creators',
  'trends',
  'competitors',
  'seo',
  'suppliers',
  'margin',
  'landing',
  'reviews',
  'alerts',
  'mail',
  'crm',
  'business',
  'ops',
  'agents',
  'models',
  'workforce',
  'org',
  'owner',
  'leads',
  'workflows',
  'bots',
  'logs',
  'strategy',
  'finance',
  'development',
  'automation',
];

const TAB_ID_SET = new Set(STUDIO_TAB_IDS);

/**
 * True only for a real tab. Deliberately case-SENSITIVE and exact: the tabs are
 * the ids above and nothing else. Lowercasing here would quietly widen the
 * surface again, which is the failure being fixed.
 */
export function isStudioTab(value) {
  return typeof value === 'string' && TAB_ID_SET.has(value);
}

export default STUDIO_TAB_IDS;