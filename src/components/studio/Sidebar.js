'use client';

import { useState } from 'react';
import { useStudio } from './StudioContext.js';
import { COMMAND_TABS, EXECUTIVE_TABS } from './constants.js';
import {
  MessageCircle, Home, LayoutDashboard, Activity, Brain, Megaphone, FileText, Cpu,
  Wand2, Image as ImageIcon, Scissors, Video, Music, Braces, Share2, Rss, TrendingUp,
  Users, BarChart3, Truck, PoundSterling, LayoutTemplate, Star, CalendarDays, Boxes,
  Server, Crown, MonitorPlay, Workflow, Bot, ScrollText, Settings, GitBranch, Mail,
  Briefcase, LayoutGrid, CircleDot, ChevronDown, Crown as CrownIcon, Sparkles,
} from 'lucide-react';

const ICON_MAP = {
  MessageCircle, Home, LayoutDashboard, Activity, Brain, Megaphone, FileText, Cpu,
  Wand2, ImageIcon, Scissors, Video, Music, Braces, Share2, Rss, TrendingUp,
  Users, BarChart3, Truck, PoundSterling, LayoutTemplate, Star, CalendarDays, Boxes,
  Server, Crown, MonitorPlay, Workflow, Bot, ScrollText, Settings, GitBranch, Mail,
  Briefcase, LayoutGrid,
};

function SectionLabel({ children }) {
  return (
    <div className="px-3 pt-5 pb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--pctg-text-muted)]">
      {children}
    </div>
  );
}

export default function Sidebar() {
  const { activeTab, setActiveTab, NAV_SECTIONS, setSettingsOpen, manualCount, openOwnerPortal } = useStudio();
  const [toolboxOpen, setToolboxOpen] = useState(false);

  const navItem = (tabId, label, Icon, { active, onClick, badge } = {}) => {
    const isActive = active ?? activeTab === tabId;
    return (
      <button
        type="button"
        key={tabId}
        onClick={onClick || (() => setActiveTab(tabId))}
        className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition-colors ${
          isActive
            ? 'bg-[#C026D3] text-white shadow-[0_4px_12px_rgba(192,38,211,0.35)]'
            : 'text-[var(--pctg-text)] hover:bg-[var(--pctg-nav-hover)]'
        }`}
      >
        <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : 'text-[var(--pctg-text-muted)]'}`} />
        <span className="truncate font-medium">{label}</span>
        {badge != null && badge > 0 && (
          <span className="ml-auto flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F97316] px-1 text-[10px] font-bold text-white">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </button>
    );
  };

  return (
    <aside className="w-[248px] shrink-0 flex flex-col border-r border-[var(--pctg-border)] bg-[var(--pctg-surface)] font-sans">
      {/* Brand */}
      <div className="flex items-center gap-3 px-4 py-4">
        <img src="/brand/icon.png" alt="PCTG brand icon" className="h-10 w-10 rounded-xl shadow-[0_4px_12px_rgba(192,38,211,0.3)]" />
        <div className="min-w-0 leading-tight">
          <div className="text-sm font-black text-[var(--pctg-text)] tracking-wide">
            PCTG<span className="text-[#C026D3]">.</span>AIGEN
          </div>
          <div className="text-[9px] font-semibold uppercase tracking-[0.22em] text-[var(--pctg-text-muted)]">Command Center</div>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-2 pb-3">
        {/* Command */}
        <SectionLabel>Command</SectionLabel>
        <div className="space-y-0.5">
          {COMMAND_TABS.map((t) => {
            const Icon = ICON_MAP[t.icon] || CircleDot;
            if (t.drawer) {
              return navItem(t.id, t.label, Icon, { onClick: () => setSettingsOpen(true) });
            }
            return navItem(t.id, t.label, Icon, {});
          })}
        </div>

        {/* Executive */}
        <SectionLabel>Executive</SectionLabel>
        <div className="space-y-0.5">
          {EXECUTIVE_TABS.map((t) => {
            const Icon = ICON_MAP[t.icon] || CircleDot;
            return (
              <div key={t.id} className="relative">
                {navItem(t.id, t.label, Icon, {})}
                <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[9px] font-bold text-[var(--pctg-text-muted)]">{t.sub}</span>
              </div>
            );
          })}
        </div>

        {/* Toolbox */}
        <SectionLabel>All tools</SectionLabel>
        <button
          type="button"
          onClick={() => setToolboxOpen((v) => !v)}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-[var(--pctg-text)] hover:bg-[var(--pctg-nav-hover)] transition-colors"
        >
          <LayoutGrid className="w-4 h-4 text-[var(--pctg-text-muted)]" />
          <span className="truncate">Toolbox</span>
          <ChevronDown className={`ml-auto w-4 h-4 text-[var(--pctg-text-muted)] transition-transform ${toolboxOpen ? 'rotate-180' : ''}`} />
        </button>
        {toolboxOpen && (
          <div className="mt-1">
            {NAV_SECTIONS.filter((s) => s.id !== 'command').map((section) => (
              <div key={section.id}>
                <div className="px-3 pt-3 pb-1 text-[9px] font-bold uppercase tracking-[0.14em] text-[var(--pctg-text-muted)]">
                  {section.label}
                </div>
                <div className="space-y-0.5">
                  {section.tabs.map((tab) => {
                    const Icon = ICON_MAP[tab.icon] || CircleDot;
                    if (tab.id === 'owner') {
                      return navItem(tab.id, tab.name, Icon, {
                        badge: manualCount,
                        onClick: () => openOwnerPortal('manual-actions'),
                      });
                    }
                    return navItem(tab.id, tab.name, Icon, {});
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Footer CTAs */}
      <div className="p-3 space-y-2 border-t border-[var(--pctg-border)]">
        <button
          type="button"
          onClick={() => setActiveTab('genie')}
          className="w-full flex items-center justify-center gap-2 rounded-full bg-[#C026D3] px-3 py-2.5 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(192,38,211,0.35)] hover:bg-[#9D1FB0] transition-colors"
        >
          <Sparkles className="w-3.5 h-3.5" /> Ask the Genie
        </button>
        <button
          type="button"
          onClick={() => openOwnerPortal('manual-actions')}
          className="w-full flex items-center justify-center gap-2 rounded-full border border-[var(--pctg-border)] bg-[var(--pctg-surface)] px-3 py-2 text-xs font-semibold text-[var(--pctg-text)] hover:bg-[var(--pctg-nav-hover)] transition-colors"
        >
          <CrownIcon className="w-3.5 h-3.5 text-[#C026D3]" /> Owner Portal
          {manualCount > 0 && (
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#F97316] px-1 text-[10px] font-bold text-white">
              {manualCount > 99 ? '99+' : manualCount}
            </span>
          )}
        </button>
      </div>
    </aside>
  );
}