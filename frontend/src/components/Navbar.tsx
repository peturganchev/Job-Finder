import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { MAIN_TABS } from './navTabs';
import { LANGS, useLang, useT } from '../i18n';
import { shellStrings } from '../i18n/strings/shell';


interface NavbarProps {
  currentTab: string;
  onSelectTab: (tab: string) => void;
  onOpenAuth: () => void;
  onOpenWaitlist: () => void;
  onOpenAdmin: () => void;
  onOpenPrivacy: () => void;
  apiHealthy: boolean;
  apiWaking?: boolean;
  onWakeBackend?: () => void;
  counts?: Partial<Record<string, number>>;
  lastScanLabel?: string | null;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentTab,
  onSelectTab,
  onOpenAuth,
  onOpenWaitlist,
  onOpenAdmin,
  onOpenPrivacy,
  apiHealthy,
  apiWaking = false,
  onWakeBackend,
  counts = {},
  lastScanLabel,
}) => {
  const { user, signOut, isWaitlistAdmin } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { lang, setLang } = useLang();
  const t = useT(shellStrings);
  const otherLang = LANGS.find((l) => l.id !== lang)!;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const items = () => Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
    items()[0]?.focus();
    const outside = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const list = items();
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        const next = e.key === 'ArrowDown' ? (i + 1) % list.length : (i - 1 + list.length) % list.length;
        list[next]?.focus();
      }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  const choose = (action: () => void) => {
    setMenuOpen(false);
    action();
  };

  const menuItem =
    'w-full text-left min-h-[44px] px-3 rounded-md text-sm font-semibold text-ink hover:bg-subtle ui-interactive';

  return (
    <header className="shrink-0 flex flex-wrap items-center gap-x-8 gap-y-2 px-4 sm:px-6 py-3 bg-surface border-b border-line">
      <button
        type="button"
        onClick={() => onSelectTab('jobs')}
        className="flex items-center gap-2.5 min-h-[44px] text-xl font-bold tracking-tight text-ink ui-interactive"
      >
        <span aria-hidden="true" className="flex items-center justify-center w-6 h-6 rounded-md bg-ink">
          <span className="block w-2 h-2 rounded-full bg-accent" />
        </span>
        <span>Job-Finder</span>
      </button>

      {user && (
        <nav aria-label={t('mainNav')} className="hidden md:flex flex-wrap gap-1">
          {MAIN_TABS.map((tab) => {
            const active = currentTab === tab.id;
            const count = counts[tab.id];
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(tab.id)}
                className={`flex items-center gap-2 min-h-[44px] px-3.5 rounded-lg text-sm ui-interactive ${
                  active ? 'bg-subtle font-bold text-ink' : 'font-semibold text-muted hover:bg-subtle hover:text-ink'
                }`}
              >
                {t(tab.labelKey)}
                {count !== undefined && <span className="font-mono text-xs tabular-nums font-medium text-muted">{count}</span>}
              </button>
            );
          })}
        </nav>
      )}

      <div className="flex items-center gap-4 ml-auto">
        {/* Server status only while it is not ready (Render free tier sleeps). */}
        {!apiHealthy && (
          <button
            type="button"
            onClick={!apiWaking ? onWakeBackend : undefined}
            disabled={apiWaking}
            className="flex items-center gap-2 min-h-[44px] px-2 text-sm text-muted hover:text-ink disabled:hover:text-muted ui-interactive"
          >
            {apiWaking && <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin" />}
            <span>{apiWaking ? t('serverWaking') : t('serverAsleep')}</span>
          </button>
        )}
        {apiHealthy && lastScanLabel && (
          <span className="hidden sm:inline text-xs font-medium tabular-nums text-muted">{lastScanLabel}</span>
        )}

        {user ? (
          <div ref={menuRef} className="relative">
            <button
              ref={triggerRef}
              type="button"
              aria-label={t('profileMenu')}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
              className="w-11 h-11 rounded-full border border-line bg-surface text-ink font-bold hover:bg-subtle ui-interactive"
            >
              {user.email?.[0]?.toUpperCase() || '?'}
            </button>
            {menuOpen && (
              <div
                role="menu"
                aria-label={t('profileMenu')}
                className="panel-enter absolute right-0 top-full mt-2 z-50 w-64 p-1.5 rounded-xl border border-line bg-surface shadow-sm"
              >
                <p className="px-3 pt-2 pb-2 text-xs text-muted truncate">{user.email}</p>
                <button role="menuitem" type="button" className={menuItem} onClick={() => choose(() => onSelectTab('settings'))}>
                  {t('settings')}
                </button>
                {isWaitlistAdmin && (
                  <button role="menuitem" type="button" className={menuItem} onClick={() => choose(() => onSelectTab('roadmap'))}>
                    {t('roadmap')}
                  </button>
                )}
                {isWaitlistAdmin && (
                  <button role="menuitem" type="button" className={menuItem} onClick={() => choose(onOpenAdmin)}>
                    {t('accessRequests')}
                  </button>
                )}
                <button role="menuitem" type="button" className={menuItem} onClick={() => choose(toggleTheme)}>
                  {theme === 'dark' ? t('lightTheme') : t('darkTheme')}
                </button>
                <button role="menuitem" type="button" lang={otherLang.id} className={menuItem} onClick={() => choose(() => setLang(otherLang.id))}>
                  {otherLang.label}
                </button>
                <button role="menuitem" type="button" className={menuItem} onClick={() => choose(onOpenPrivacy)}>
                  {t('privacy')}
                </button>
                <div aria-hidden="true" className="my-1 h-px bg-line" />
                <button role="menuitem" type="button" className={`${menuItem} text-muted`} onClick={() => choose(signOut)}>
                  {t('signOut')}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-[44px] px-3 rounded-lg text-sm font-semibold text-muted hover:bg-subtle hover:text-ink ui-interactive"
            >
              {theme === 'dark' ? t('lightTheme') : t('darkTheme')}
            </button>
            <button
              type="button"
              lang={otherLang.id}
              onClick={() => setLang(otherLang.id)}
              className="min-h-[44px] px-3 rounded-lg text-sm font-semibold text-muted hover:bg-subtle hover:text-ink ui-interactive"
            >
              {otherLang.label}
            </button>
            <button
              type="button"
              onClick={onOpenWaitlist}
              className="hidden sm:flex items-center min-h-[44px] px-4 rounded-lg border border-line text-sm text-ink font-semibold hover:bg-subtle ui-interactive"
            >
              {t('requestAccess')}
            </button>
            <button
              type="button"
              onClick={onOpenAuth}
              className="flex items-center min-h-[44px] px-4 rounded-lg bg-ink text-sm text-surface font-semibold hover:opacity-90 ui-interactive"
            >
              {t('signIn')}
            </button>
          </div>
        )}
      </div>
    </header>
  );
};
