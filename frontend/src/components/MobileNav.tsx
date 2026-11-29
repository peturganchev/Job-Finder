import React from 'react';
import { MAIN_TABS } from './navTabs';

interface MobileNavProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  counts?: Partial<Record<string, number>>;
}

export const MobileNav: React.FC<MobileNavProps> = ({ currentTab, onSelectTab, counts = {} }) => (
  <nav
    aria-label="Основна навигация"
    className="md:hidden shrink-0 grid grid-cols-4 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)]"
  >
    {MAIN_TABS.map((tab) => {
      const active = currentTab === tab.id;
      const count = counts[tab.id];
      return (
        <button
          key={tab.id}
          type="button"
          aria-current={active ? 'page' : undefined}
          onClick={() => onSelectTab(tab.id)}
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[56px] text-sm ${
            active ? 'font-bold text-ink bg-subtle' : 'font-semibold text-muted'
          }`}
        >
          <span>{tab.label}</span>
          {count !== undefined && <span className="font-mono text-xs font-medium text-muted">{count}</span>}
        </button>
      );
    })}
  </nav>
);
