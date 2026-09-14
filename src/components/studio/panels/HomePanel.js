'use client';

import { useEffect, useState } from 'react';
import { Boxes, Brain, Megaphone, Share2, Activity, BarChart3, CalendarDays, Trophy, Loader2, RefreshCw, Sparkles, Wand2, ArrowRight, Download, CheckCircle2, Target } from 'lucide-react';
import { PanelLabel, StepBadge, InfoTip } from '../StudioUi';
import { MARKET_KINDS, MARKET_CTA } from '../constants';
import { useStudio } from '../StudioContext';
import VividDashboard from './VividDashboard';

export default function HomePanel() {
  const { health, hub, loadHub, setActiveTab, activeTabMeta, NAV_SECTIONS, marketKind, setMarketKind, market, setMarket, runMarketing, jumpToPoster, jumpToSocial, jumpToAdvert } = useStudio();
  const [ownerData, setOwnerData] = useState(null);
  const [ownerStatus, setOwnerStatus] = useState('idle');
  const [autoScheduleMessage, setAutoScheduleMessage] = useState('');
  const onTab = setActiveTab;
  const d = hub.data;
  const actions = [];

  return (
    <div>
      <VividDashboard />
    </div>
  );
}
