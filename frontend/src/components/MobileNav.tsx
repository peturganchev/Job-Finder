import React from 'react';
import { MAIN_TABS } from './navTabs';
import { useT } from '../i18n';
import { shellStrings } from '../i18n/strings/shell';

interface MobileNavProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  counts?: Partial<Record<string, number>>;
}

export const MobileNav: React.FC<MobileNavProps> = ({ currentTab, onSelectTab, counts = {} }) => {
  const t = useT(shellStrings);
  return (
  <nav
    aria-label={t('mainNav')}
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
          className={`flex flex-col items-center justify-center gap-0.5 min-h-[56px] text-xs transition-colors duration-200 ease-weighted ${
            active ? 'font-bold text-ink bg-subtle' : 'font-semibold text-muted hover:text-ink'
          }`}
        >
          <span className="flex items-center gap-1.5">
            {active && <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-accent" />}
            <span>{t(tab.labelKey)}</span>
          </span>
          {count !== undefined && <span className="font-mono text-xs tabular-nums font-medium text-muted">{count}</span>}
        </button>
      );
    })}
  </nav>
  );
};
