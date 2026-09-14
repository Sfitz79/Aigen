'use client';

import { useParams } from 'next/navigation';
import StudioShell from '@/components/studio/StudioShell';
import PanelErrorBoundary from '@/components/studio/PanelErrorBoundary';
import { PANEL_REGISTRY } from '@/components/studio/panels/PanelRegistry';

const TAB_LABELS = {
  home: 'Home dashboard',
  genie: 'Marketing Genie',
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

export default function StudioTab() {
  const params = useParams();
  const tab = typeof params?.tab === 'string' ? params.tab : 'home';
  const Panel = PANEL_REGISTRY[tab] || PANEL_REGISTRY.home;
  const tabLabel = TAB_LABELS[tab] || 'Studio workspace';

  return (
    <main aria-label={`${tabLabel} workspace`} className="contents">
      <StudioShell>
        <PanelErrorBoundary key={tab}>
          <Panel />
        </PanelErrorBoundary>
      </StudioShell>
    </main>
  );
}