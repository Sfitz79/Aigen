import { notFound } from 'next/navigation';
import StudioTabClient from '@/components/studio/StudioTabClient';
import { isStudioTab } from '@/lib/studioTabs';

/**
 * The studio is one tabbed page: /<tab>.
 *
 * This is a SERVER component on purpose, for two Next 16 reasons that both come
 * from the shipped docs rather than from habit:
 *
 *  1. notFound() is documented as callable from Server Components, Server
 *     Functions and Route Handlers - NOT from Client Components. Calling it from
 *     the old 'use client' page would not be a supported way to get a 404.
 *  2. params is an async Request-time API in Next 16, so it must be awaited.
 *
 * WHY THE VALIDATION LIVES HERE
 * -----------------------------
 * This page used to be a client component that did:
 *
 *     const Panel = PANEL_REGISTRY[tab] || PANEL_REGISTRY.home;
 *
 * so every string in the URL rendered the Home dashboard and returned HTTP 200.
 * Measured live before the fix: /definitely-not-a-tab returned 200 and a
 * 39,956-byte studio shell, structurally identical to a real tab. A bad link
 * looked like a working page, and the panel's accessible name said "Studio
 * workspace" while the content was actually Home - the name lied about what was
 * on screen. Every arbitrary URL also counted as a valid page to any crawler.
 *
 * notFound() throws NEXT_HTTP_ERROR_FALLBACK;404, terminates the segment, and
 * makes Next inject <meta name="robots" content="noindex" /> - which is exactly
 * the behaviour a soft-404 should have had.
 */
export default async function StudioTab({ params }) {
  const { tab } = await params;

  // Unknown must never quietly become "show Home". Fail closed.
  if (!isStudioTab(tab)) {
    notFound();
  }

  return <StudioTabClient tab={tab} />;
}