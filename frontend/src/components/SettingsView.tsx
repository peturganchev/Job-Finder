import React, { useState, useEffect, useRef } from 'react';
import { Save, CheckCircle2, AlertCircle, Loader2, Eye, EyeOff, Plus, X, Sun, Moon, RefreshCw } from 'lucide-react';
import { apiGetSettings, apiUpdateSettings, apiVerifyGeminiKey, type SettingsData } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';
import { LANGS, useLang, useT } from '../i18n';
import { settingsStrings } from '../i18n/strings/settings';

interface SettingsViewProps {
  onOpenAdmin: () => void;
  uiMode?: 'simple' | 'pro';
  onUIModeChange?: (mode: 'simple' | 'pro') => void;
  onSettingsSaved?: (sources: string[], maxJobs: number) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ onOpenAdmin, uiMode, onUIModeChange, onSettingsSaved }) => {
  const { user, session, isWaitlistAdmin } = useAuth();
  const { showSuccess, showError } = useToast();
  const t = useT(settingsStrings);
  const { lang, setLang } = useLang();

  // Settings State
  const [loading, setLoading] = useState<boolean>(false);
  void loading;
  void setLoading;
  const [saving, setSaving] = useState<boolean>(false);
  // Saving before the stored settings arrive would overwrite them with empty lists.
  const [settingsLoaded, setSettingsLoaded] = useState<boolean>(false);
  const [prevUserId, setPrevUserId] = useState<string | undefined>(user?.id);
  if (prevUserId !== user?.id) {
    setPrevUserId(user?.id);
    setSettingsLoaded(false);
  }
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // UI Mode & Theme
  const [currentUIMode, setCurrentUIMode] = useState<'simple' | 'pro'>(() => {
    return uiMode || (localStorage.getItem('jf_ui_mode') as 'simple' | 'pro') || 'simple';
  });
  const { theme, setTheme, applyServerTheme } = useTheme();

  // Active Sources (Persistent with localStorage fallback)
  const [activeSources, setActiveSources] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('jf_active_sources');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((s: string) => s.replace('.', '_'));
        }
      }
    } catch {}
    return [
      'dev_bg',
      'jobs_bg',
      'linkedin',
      'euremotejobs',
      'hackernews',
      'himalayas',
      'remoteok',
      'weworkremotely',
    ];
  });

  // Gemini state
  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [maskedKey, setMaskedKey] = useState<string>('');
  const [showKey, setShowKey] = useState<boolean>(false);
  const [selectedModel, setSelectedModel] = useState<string>('antigravity-preview-latest');
  const [availableModels, setAvailableModels] = useState<string[]>([
    'antigravity-preview-latest',
    'gemini-3.8-flash',
    'gemini-3.5-flash',
    'gemini-3.5-flash-lite',
    'gemini-flash-lite-latest',
  ]);
  const [verifyingKey, setVerifyingKey] = useState<boolean>(false);
  const [keyValidationStatus, setKeyValidationStatus] = useState<{
    valid: boolean;
    message: string;
  } | null>(null);

  // Blacklist state
  const [blacklistTitles, setBlacklistTitles] = useState<string[]>([]);
  const [newTitle, setNewTitle] = useState<string>('');

  const [searchKeywords, setSearchKeywords] = useState<string[]>([]);
  const [newKeyword, setNewKeyword] = useState<string>('');

  const [blacklistCompanies, setBlacklistCompanies] = useState<string[]>([]);
  const [newCompany, setNewCompany] = useState<string>('');

  // Search defaults
  const [location, setLocation] = useState<string>('Bulgaria');
  const [remoteLocation, setRemoteLocation] = useState<string>('Worldwide');
  const [maxJobsPerSource, setMaxJobsPerSource] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('jf_max_jobs_per_source');
      if (saved) return Number(saved) || 25;
    } catch {}
    return 25;
  });

  // Keep latest token and translator in refs so JWT refreshes or language switches do not re-fetch and overwrite unsaved edits.
  const tokenRef = useRef<string | undefined>(session?.access_token);
  useEffect(() => {
    tokenRef.current = session?.access_token;
  }, [session?.access_token]);

  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);

  // Load settings on mount or user switch
  useEffect(() => {
    let active = true;
    apiGetSettings(tokenRef.current)
      .then((data: SettingsData) => {
        if (!active) return;
        if (data.ui_mode) {
          setCurrentUIMode(data.ui_mode);
          localStorage.setItem('jf_ui_mode', data.ui_mode);
        }
        if (data.theme) {
          applyServerTheme(data.theme);
        }
        if (data.active_sources && data.active_sources.length > 0) {
          const normalized = data.active_sources.map((s) => s.replace('.', '_'));
          setActiveSources(normalized);
          localStorage.setItem('jf_active_sources', JSON.stringify(normalized));
        }
        if (data.gemini_api_key_masked) {
          setMaskedKey(data.gemini_api_key_masked);
        }
        if (data.gemini_model) {
          setSelectedModel(data.gemini_model);
        }
        if (data.available_models && data.available_models.length > 0) {
          setAvailableModels(data.available_models);
        }
        if (Array.isArray(data.blacklist_title)) {
          setBlacklistTitles(data.blacklist_title);
        }
        if (data.search_keywords) setSearchKeywords(data.search_keywords);
        if (data.blacklist_companies) {
          setBlacklistCompanies(data.blacklist_companies);
        }
        if (data.location) setLocation(data.location);
        if (data.remote_location) setRemoteLocation(data.remote_location);
        if (data.max_jobs_per_source) {
          setMaxJobsPerSource(data.max_jobs_per_source);
          localStorage.setItem('jf_max_jobs_per_source', String(data.max_jobs_per_source));
        }
        setSettingsLoaded(true);
      })
      .catch((err) => {
        console.error('Failed to load settings:', err);
        if (active) {
          setStatusMsg({ type: 'error', text: tRef.current('loadError') });
        }
      });
    return () => {
      active = false;
    };
  }, [user?.id, applyServerTheme]);

  // Verify Key Handler (empty input = the saved key, checked by the backend)
  const handleVerifyKey = async () => {
    const keyToTest = apiKeyInput.trim();
    if (!keyToTest && !maskedKey) {
      setKeyValidationStatus({
        valid: false,
        message: t('enterKey'),
      });
      return;
    }

    setVerifyingKey(true);
    setKeyValidationStatus(null);
    try {
      const res = await apiVerifyGeminiKey(keyToTest, session?.access_token);
      setKeyValidationStatus({
        valid: res.valid,
        message: res.message,
      });
      if (res.valid && res.models && res.models.length > 0) {
        setAvailableModels(res.models);
        if (!res.models.includes(selectedModel)) {
          setSelectedModel(res.models[0]);
        }
      }
    } catch (err: unknown) {
      setKeyValidationStatus({
        valid: false,
        message: err instanceof Error ? err.message : t('verifyError'),
      });
    } finally {
      setVerifyingKey(false);
    }
  };

  // Blacklist helper
  const addTitleTags = (rawInput: string) => {
    const pieces = rawInput
      .split(/[\n,;]+/)
      .map((k) => k.trim())
      .filter((k) => k.length > 0);
    if (pieces.length === 0) return;
    setBlacklistTitles((prev) => Array.from(new Set([...prev, ...pieces])));
    setNewTitle('');
  };

  const addKeywordTags = (rawInput: string) => {
    const pieces = rawInput
      .split(/[\n,;]+/)
      .map((k) => k.trim())
      .filter((k) => k.length > 0);
    if (pieces.length === 0) return;
    setSearchKeywords((prev) => {
      const next = [...prev];
      pieces.forEach((p) => {
        if (!next.some((x) => x.toLowerCase() === p.toLowerCase())) next.push(p);
      });
      return next;
    });
    setNewKeyword('');
  };

  const addCompanyTags = (rawInput: string) => {
    const pieces = rawInput
      .split(/[\n,;]+/)
      .map((k) => k.trim())
      .filter((k) => k.length > 0);
    if (pieces.length === 0) return;
    setBlacklistCompanies((prev) => Array.from(new Set([...prev, ...pieces])));
    setNewCompany('');
  };

  // Save Settings Handler
  const handleSaveSettings = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      const payload: {
        gemini_api_key?: string | null;
        gemini_model?: string;
        blacklist_title?: string[];
        search_keywords?: string[];
        blacklist_companies?: string[];
        location?: string;
        remote_location?: string;
        max_jobs_per_source?: number;
        ui_mode?: 'simple' | 'pro';
        theme?: 'dark' | 'light';
        active_sources?: string[];
      } = {
        gemini_model: selectedModel,
        blacklist_title: blacklistTitles,
        search_keywords: searchKeywords,
        blacklist_companies: blacklistCompanies,
        location,
        remote_location: remoteLocation,
        max_jobs_per_source: maxJobsPerSource,
        ui_mode: currentUIMode,
        theme,
        active_sources: activeSources,
      };

      if (apiKeyInput.trim()) {
        payload.gemini_api_key = apiKeyInput.trim();
      }

      // Save UI preferences and platforms to local storage immediately
      const normalizedSources = activeSources.map((s) => s.replace('.', '_'));
      localStorage.setItem('jf_active_sources', JSON.stringify(normalizedSources));
      localStorage.setItem('jf_max_jobs_per_source', String(maxJobsPerSource));
      localStorage.setItem('jf_ui_mode', currentUIMode);
      localStorage.setItem('jf_theme', theme);

      if (onUIModeChange) {
        onUIModeChange(currentUIMode);
      }
      if (onSettingsSaved) {
        onSettingsSaved(normalizedSources, maxJobsPerSource);
      }

      const res = await apiUpdateSettings(payload, session?.access_token);
      const successText = res.message || t('saved');
      setStatusMsg({
        type: 'success',
        text: successText,
      });
      showSuccess(successText);
      if (apiKeyInput.trim()) {
        setMaskedKey(`${apiKeyInput.trim().slice(0, 6)}...${apiKeyInput.trim().slice(-4)}`);
        setApiKeyInput('');
      }
    } catch (err: unknown) {
      const errorText = err instanceof Error ? err.message : t('saveError');
      setStatusMsg({
        type: 'error',
        text: errorText,
      });
      showError(errorText);
    } finally {
      setSaving(false);
    }
  };

  const sectionLabel = 'section-kicker';
  const card = 'p-6 sm:p-8 rounded-xl bg-surface border border-line space-y-5';
  const inputCls =
    'w-full bg-surface border border-line rounded-lg px-3.5 min-h-[44px] text-base text-ink placeholder:text-muted transition-colors duration-200 ease-weighted focus:border-ink';
  const secondaryBtn =
    'min-h-[42px] px-3.5 rounded-lg border border-line bg-transparent text-ink hover:bg-subtle text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0 ui-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent';
  const tagBox = 'flex flex-wrap gap-2 p-3 rounded-lg border border-line bg-surface min-h-[50px] items-center transition-colors duration-200 ease-weighted focus-within:border-ink focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink';
  const tagCls =
    'inline-flex items-center gap-1.5 pl-2.5 pr-1 min-h-[32px] rounded-md border border-line bg-subtle text-ink text-sm font-medium';
  const tagRemove =
    'min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-md text-muted hover:text-ink ui-interactive';
  const tagInput =
    'bg-transparent border-none text-base text-ink placeholder:text-muted outline-none w-full px-1 min-h-[32px]';
  const addBtn =
    'min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-line bg-transparent text-ink hover:bg-subtle shrink-0 ui-interactive';

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="pb-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink mb-1">
            {t('title')}
          </h1>
          <p className="text-sm text-muted">
            {t('subtitle')}
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveSettings}
          disabled={saving || !settingsLoaded}
          className="min-h-[42px] px-4 rounded-lg bg-accent text-on-accent font-semibold text-sm flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 ui-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('saving')}</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>{t('save')}</span>
            </>
          )}
        </button>
      </div>

      {statusMsg && (
        <div
          role={statusMsg.type === 'error' ? 'alert' : 'status'}
          className="p-4 rounded border border-line bg-subtle text-ink flex items-center gap-2.5 text-sm"
        >
          {statusMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {isWaitlistAdmin && (
        <div className="p-4 rounded-lg bg-surface border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className={sectionLabel}>{t('accessTitle')}</h2>
            <p className="text-sm text-muted mt-1">
              {t('accessBody')}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="min-h-[44px] px-3.5 rounded bg-ink text-surface text-sm font-bold shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {t('openWaitlist')}
          </button>
        </div>
      )}

      <section className={card} aria-labelledby="st-lang">
        <div>
          <h2 id="st-lang" className={sectionLabel}>{t('languageTitle')}</h2>
          <p className="text-sm text-muted mt-1">{t('languageBody')}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-labelledby="st-lang">
          {LANGS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={lang === opt.id}
              onClick={() => setLang(opt.id)}
              className={`min-h-[44px] px-4 rounded border text-left flex items-center justify-between gap-2 text-base font-semibold ${
                lang === opt.id
                  ? 'border-ink bg-subtle text-ink'
                  : 'border-line bg-transparent text-muted hover:text-ink hover:bg-subtle'
              }`}
            >
              <span>{opt.label}</span>
              {lang === opt.id && <span className="text-sm font-medium text-muted">{t('active')}</span>}
            </button>
          ))}
        </div>
      </section>

      <section className={card} aria-labelledby="st-theme">
        <div>
          <h2 id="st-theme" className={sectionLabel}>{t('themeTitle')}</h2>
          <p className="text-sm text-muted mt-1">{t('themeBody')}</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-labelledby="st-theme">
          {([
            { id: 'light', label: t('light'), icon: <Sun className="w-4 h-4" /> },
            { id: 'dark', label: t('dark'), icon: <Moon className="w-4 h-4" /> },
          ] as const).map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={theme === opt.id}
              onClick={() => setTheme(opt.id)}
              className={`min-h-[44px] px-4 rounded border text-left flex items-center justify-between gap-2 text-base font-semibold ${
                theme === opt.id
                  ? 'border-ink bg-subtle text-ink'
                  : 'border-line bg-transparent text-muted hover:text-ink hover:bg-subtle'
              }`}
            >
              <span className="flex items-center gap-2">
                {opt.icon}
                <span>{opt.label}</span>
              </span>
              {theme === opt.id && <span className="text-sm font-medium text-muted">{t('active')}</span>}
            </button>
          ))}
        </div>
      </section>

      <section className={card} aria-labelledby="st-sources">
        <div>
          <h2 id="st-sources" className={sectionLabel}>{t('sourcesTitle')}</h2>
          <p className="text-sm text-muted mt-1">
            {t('sourcesBody')}
          </p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[
            { id: 'dev_bg', label: 'DEV.BG' },
            { id: 'jobs_bg', label: 'JOBS.BG' },
            { id: 'linkedin', label: 'LinkedIn' },
            { id: 'euremotejobs', label: 'EU Remote Jobs' },
            { id: 'hackernews', label: 'Hacker News' },
            { id: 'himalayas', label: 'Himalayas' },
            { id: 'remoteok', label: 'Remote OK' },
            { id: 'weworkremotely', label: 'We Work Remotely' },
          ].map((platform) => {
            const isChecked = activeSources.some((s) => s.replace('.', '_') === platform.id);
            return (
              <label
                key={platform.id}
                className={`min-h-[44px] px-3 rounded border flex items-center gap-3 cursor-pointer ${
                  isChecked
                    ? 'border-ink bg-subtle text-ink'
                    : 'border-line bg-transparent text-muted hover:text-ink'
                }`}
              >
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => {
                    const normId = platform.id.replace('.', '_');
                    const hasIt = activeSources.some((s) => s.replace('.', '_') === normId);
                    let next: string[];
                    if (hasIt) {
                      next = activeSources.filter((s) => s.replace('.', '_') !== normId);
                    } else {
                      next = [...activeSources.map((s) => s.replace('.', '_')), normId];
                    }
                    const cleanList = Array.from(new Set(next));
                    setActiveSources(cleanList);
                    localStorage.setItem('jf_active_sources', JSON.stringify(cleanList));
                  }}
                  className="w-4 h-4"
                />
                <span className="text-sm font-semibold">{platform.label}</span>
              </label>
            );
          })}
        </div>

        <div className="pt-4 border-t border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <label htmlFor="st-max" className="block text-base font-semibold text-ink">{t('maxJobs')}</label>
            <span className="text-sm text-muted">{t('maxJobsBody')}</span>
          </div>
          <select
            id="st-max"
            value={maxJobsPerSource}
            onChange={(e) => {
              const val = Number(e.target.value);
              setMaxJobsPerSource(val);
              localStorage.setItem('jf_max_jobs_per_source', String(val));
            }}
            className={`${inputCls} sm:w-auto min-w-[200px]`}
          >
            <option value={25}>{t('jobs25')}</option>
            <option value={50}>{t('jobs50')}</option>
            <option value={100}>{t('jobs100')}</option>
          </select>
        </div>
      </section>

      <section className={card} aria-labelledby="st-gemini">
        <div>
          <h2 id="st-gemini" className={sectionLabel}>Gemini</h2>
          <p className="text-sm text-muted mt-1">
            {t('geminiBody')}
          </p>
        </div>

        <div className="space-y-2">
          <label htmlFor="st-key" className="block text-base font-semibold text-ink">
            {t('geminiKey')}
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                id="st-key"
                type={showKey ? 'text' : 'password'}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={maskedKey ? t('activeKey', { key: maskedKey }) : t('keyPh')}
                className={`${inputCls} pr-12 font-mono`}
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                aria-label={showKey ? t('hideKey') : t('showKey')}
                className="absolute right-0 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-muted hover:text-ink"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <button
              type="button"
              onClick={handleVerifyKey}
              disabled={verifyingKey || (!apiKeyInput.trim() && !maskedKey)}
              className={secondaryBtn}
            >
              {verifyingKey && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{t('testKey')}</span>
            </button>
          </div>

          {keyValidationStatus && (
            <div
              role="status"
              className="p-2.5 rounded border border-line bg-subtle text-ink text-sm flex items-center gap-2"
            >
              {keyValidationStatus.valid ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{keyValidationStatus.message}</span>
            </div>
          )}
        </div>

        <div className="pt-4 border-t border-line space-y-2">
          <label htmlFor="st-model" className="block text-base font-semibold text-ink">
            {t('geminiModel')}
          </label>
          <div className="flex gap-2">
            <select
              id="st-model"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className={`${inputCls} flex-1 min-w-0 font-mono`}
            >
              {availableModels.map((m) => (
                <option key={m} value={m}>
                  {m} {m === 'gemini-3.5-flash' ? t('recommended') : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleVerifyKey}
              disabled={verifyingKey || (!apiKeyInput.trim() && !maskedKey)}
              title={t('loadModelsTitle')}
              className={secondaryBtn}
            >
              {verifyingKey ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>{t('loadModels')}</span>
            </button>
          </div>
          <p className="text-sm text-muted">
            {t('modelsHint')}
          </p>
        </div>
      </section>

      <section className={card} aria-labelledby="st-keywords">
        <div>
          <h2 id="st-keywords" className={sectionLabel}>{t('kwTitle')}</h2>
          <p className="text-sm text-muted mt-1">{t('kwBody')}</p>
        </div>

        <div className={tagBox}>
          {searchKeywords.map((kw) => (
            <span key={kw} className={tagCls}>
              <span>{kw}</span>
              <button
                type="button"
                onClick={() => setSearchKeywords(searchKeywords.filter((item) => item !== kw))}
                className={tagRemove}
                aria-label={t('removeItem', { name: kw })}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}

          <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
            <input
              type="text"
              aria-label={t('kwAria')}
              value={newKeyword}
              onChange={(e) => setNewKeyword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addKeywordTags(newKeyword);
                }
              }}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text');
                if (text && (text.includes(',') || text.includes('\n') || text.includes(';'))) {
                  e.preventDefault();
                  addKeywordTags(text);
                }
              }}
              placeholder={t('kwPh')}
              className={tagInput}
            />
            {newKeyword.trim() && (
              <button
                type="button"
                onClick={() => addKeywordTags(newKeyword)}
                aria-label={t('add')}
                className={addBtn}
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      <section className={card} aria-labelledby="st-bl-titles">
        <div>
          <h2 id="st-bl-titles" className={sectionLabel}>{t('blTitles')}</h2>
          <p className="text-sm text-muted mt-1">
            {t('blTitlesBody')}
          </p>
        </div>

        <div className={tagBox}>
          {blacklistTitles.map((title) => (
            <span key={title} className={tagCls}>
              <span>{title}</span>
              <button
                type="button"
                onClick={() => setBlacklistTitles(blacklistTitles.filter((item) => item !== title))}
                className={tagRemove}
                aria-label={t('removeItem', { name: title })}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}

          <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
            <input
              type="text"
              aria-label={t('addTitleAria')}
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTitleTags(newTitle);
                }
              }}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text');
                if (text && (text.includes(',') || text.includes('\n') || text.includes(';'))) {
                  e.preventDefault();
                  addTitleTags(text);
                }
              }}
              placeholder={t('addTitlePh')}
              className={tagInput}
            />
            {newTitle.trim() && (
              <button
                type="button"
                onClick={() => addTitleTags(newTitle)}
                aria-label={t('add')}
                className={addBtn}
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      <section className={card} aria-labelledby="st-bl-companies">
        <div>
          <h2 id="st-bl-companies" className={sectionLabel}>{t('blCompanies')}</h2>
          <p className="text-sm text-muted mt-1">
            {t('blCompaniesBody')}
          </p>
        </div>

        <div className={tagBox}>
          {blacklistCompanies.map((c) => (
            <span key={c} className={tagCls}>
              <span>{c}</span>
              <button
                type="button"
                onClick={() => setBlacklistCompanies(blacklistCompanies.filter((item) => item !== c))}
                className={tagRemove}
                aria-label={t('removeItem', { name: c })}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}

          <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
            <input
              type="text"
              aria-label={t('addCompanyAria')}
              value={newCompany}
              onChange={(e) => setNewCompany(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addCompanyTags(newCompany);
                }
              }}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text');
                if (text && (text.includes(',') || text.includes('\n') || text.includes(';'))) {
                  e.preventDefault();
                  addCompanyTags(text);
                }
              }}
              placeholder={t('addCompanyPh')}
              className={tagInput}
            />
            {newCompany.trim() && (
              <button
                type="button"
                onClick={() => addCompanyTags(newCompany)}
                aria-label={t('add')}
                className={addBtn}
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      <section className={card} aria-labelledby="st-defaults">
        <h2 id="st-defaults" className={sectionLabel}>{t('defaultsTitle')}</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="st-loc" className="block text-base font-semibold text-ink mb-1.5">
              {t('mainLocation')}
            </label>
            <select
              id="st-loc"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className={inputCls}
            >
              <option value="Bulgaria">{t('locBulgaria')}</option>
              <option value="Sofia">{t('locSofia')}</option>
              <option value="Plovdiv">{t('locPlovdiv')}</option>
              <option value="Varna">{t('locVarna')}</option>
              <option value="Remote">{t('locRemote')}</option>
            </select>
          </div>

          <div>
            <label htmlFor="st-remote" className="block text-base font-semibold text-ink mb-1.5">
              {t('remoteLocation')}
            </label>
            <select
              id="st-remote"
              value={remoteLocation}
              onChange={(e) => setRemoteLocation(e.target.value)}
              className={inputCls}
            >
              <option value="Worldwide">{t('remWorldwide')}</option>
              <option value="European Union">{t('remEU')}</option>
              <option value="Europe">{t('remEurope')}</option>
              <option value="UK">{t('remUK')}</option>
              <option value="USA">{t('remUSA')}</option>
            </select>
          </div>
        </div>
      </section>
    </div>
  );
};
