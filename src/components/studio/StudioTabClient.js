'use client';

import PanelErrorBoundary from '@/components/studio/PanelErrorBoundary';
import { PANEL_REGISTRY } from '@/components/studio/panels/PanelRegistry';
import OpsPanel from '@/components/studio/panels/OpsPanel';
import { TABS } from '@/components/studio/constants';

/**
 * Human labels for tabs whose panel name is better than the raw nav name.
 * Kept deliberately partial: TABS carries a real name for all 42 tabs, and the
 * old local map covered only 21, so half the studio was announced to a screen
 * reader as "Studio workspace".
 */
const TAB_LABELS = {
  home: 'Home dashboard',
  genie: 'Marketing Master',
  hub: 'Operations hub',
  market: 'Market pulse',
  brain: 'Brand brain',
  advert: 'Advert studio',
  marketing: 'Marketing suite',
  build: 'Build studio',
  social: 'Social publishing',
  seo: 'SEO and analytics',
  crm: 'CRM and leads',
  business: 'Business operations',
  owner: 'Owner Portal',
  leads: 'Leads command center',
  workflows: 'Workflows command center',
  bots: 'Bots command center',
  logs: 'Execution logs',
  strategy: 'AiGen strategy',
  finance: 'Finance command center',
  development: 'Development command center',
  automation: 'Automation command center',
};

/**
 * The panel body for a tab that the server component has ALREADY validated.
 *
 * The page passes a known-good tab, so there is no `|| PANEL_REGISTRY.home`
 * fallback here any more. It would be dead code that silently reintroduces the
 * soft-404 if the validation were ever removed from the server side.
 *
 * The studio chrome (sidebar, top bar, provider) is NOT rendered here. It lives
 * in app/[tab]/layout.js so it survives tab navigation instead of remounting -
 * a remount reset the health/social dots to amber and re-polled both endpoints
 * on every single tab click. This component now renders only the panel.
 */
export default function StudioTabClient({ tab }) {
  const Panel = tab === 'automation' ? OpsPanel : PANEL_REGISTRY[tab];
  const tabLabel = TAB_LABELS[tab] || TABS.find((t) => t.id === tab)?.name || 'Studio workspace';

  if (!Panel) {
    return <main aria-label={`${tabLabel} workspace`} className="contents"><div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">No panel is registered for “{tab}”.</div></main>;
  }

  return (
    <main aria-label={`${tabLabel} workspace`} className="contents">
      <PanelErrorBoundary key={tab}>
        <Panel />
      </PanelErrorBoundary>
    </main>
  );
}
