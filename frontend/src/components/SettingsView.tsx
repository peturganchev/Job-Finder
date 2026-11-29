import React, { useState, useEffect } from 'react';
import { Save, CheckCircle2, AlertCircle, Loader2, Eye, EyeOff, Plus, X, Sun, Moon, RefreshCw } from 'lucide-react';
import { apiGetSettings, apiUpdateSettings, apiVerifyGeminiKey, type SettingsData } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from '../context/ToastContext';

interface SettingsViewProps {
  onOpenAdmin: () => void;
  uiMode?: 'simple' | 'pro';
  onUIModeChange?: (mode: 'simple' | 'pro') => void;
  onSettingsSaved?: (sources: string[], maxJobs: number) => void;
}

const DEFAULT_BLACKLIST_TITLES = [
  'Senior Director',
  'VP of',
  'Head of AI',
  'Lead Architect',
  'Principal Engineer',
  'WordPress',
  'PHP Developer',
  'Frontend React',
  'iOS Developer',
  'Android Developer',
  'Java Developer',
  '.NET Developer',
  'Manual QA',
];

export const SettingsView: React.FC<SettingsViewProps> = ({ onOpenAdmin, uiMode, onUIModeChange, onSettingsSaved }) => {
  const { session, isWaitlistAdmin } = useAuth();
  const { showSuccess, showError } = useToast();

  // Settings State
  const [loading, setLoading] = useState<boolean>(false);
  void loading;
  void setLoading;
  const [saving, setSaving] = useState<boolean>(false);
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
  const [selectedModel, setSelectedModel] = useState<string>('gemini-3.5-flash');
  const [availableModels, setAvailableModels] = useState<string[]>([
    'gemini-3.8-flash',
    'gemini-3.5-flash',
    'gemini-2.5-pro',
    'antigravity-preview-latest',
  ]);
  const [verifyingKey, setVerifyingKey] = useState<boolean>(false);
  const [keyValidationStatus, setKeyValidationStatus] = useState<{
    valid: boolean;
    message: string;
  } | null>(null);

  // Blacklist state
  const [blacklistTitles, setBlacklistTitles] = useState<string[]>(DEFAULT_BLACKLIST_TITLES);
  const [newTitle, setNewTitle] = useState<string>('');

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

  // Load settings on mount
  useEffect(() => {
    apiGetSettings(session?.access_token)
      .then((data: SettingsData) => {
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
        if (data.blacklist_title && data.blacklist_title.length > 0) {
          setBlacklistTitles(data.blacklist_title);
        }
        if (data.blacklist_companies) {
          setBlacklistCompanies(data.blacklist_companies);
        }
        if (data.location) setLocation(data.location);
        if (data.remote_location) setRemoteLocation(data.remote_location);
        if (data.max_jobs_per_source) {
          setMaxJobsPerSource(data.max_jobs_per_source);
          localStorage.setItem('jf_max_jobs_per_source', String(data.max_jobs_per_source));
        }
      })
      .catch((err) => {
        console.error('Failed to load settings:', err);
      });
  }, [session, applyServerTheme]);

  // Verify Key Handler (empty input = the saved key, checked by the backend)
  const handleVerifyKey = async () => {
    const keyToTest = apiKeyInput.trim();
    if (!keyToTest && !maskedKey) {
      setKeyValidationStatus({
        valid: false,
        message: 'Моля, въведете API ключ преди тестване.',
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
        message: err instanceof Error ? err.message : 'Грешка при верификация.',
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
      const successText = res.message || 'Настройките бяха запазени успешно!';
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
      const errorText = err instanceof Error ? err.message : 'Грешка при запис на настройките.';
      setStatusMsg({
        type: 'error',
        text: errorText,
      });
      showError(errorText);
    } finally {
      setSaving(false);
    }
  };

  const sectionLabel = 'text-[13px] font-semibold uppercase tracking-wider text-muted';
  const card = 'p-6 sm:p-8 rounded-lg bg-surface border border-line space-y-5';
  const inputCls =
    'w-full bg-surface border border-muted/70 rounded px-3.5 min-h-[44px] text-base text-ink placeholder:text-muted focus:border-ink';
  const secondaryBtn =
    'min-h-[44px] px-3.5 rounded border border-line bg-transparent text-ink hover:bg-subtle text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent';
  const tagBox = 'flex flex-wrap gap-2 p-3 rounded border border-muted/70 bg-surface min-h-[50px] items-center focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink';
  const tagCls =
    'inline-flex items-center gap-1.5 pl-2.5 pr-1 min-h-[32px] rounded border border-line bg-subtle text-ink text-sm font-medium';
  const tagRemove =
    'min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded text-muted hover:text-ink';
  const tagInput =
    'bg-transparent border-none text-base text-ink placeholder:text-muted outline-none w-full px-1 min-h-[32px]';
  const addBtn =
    'min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded border border-line bg-transparent text-ink hover:bg-subtle shrink-0';

  return (
    <div className="max-w-4xl mx-auto space-y-8">
      <div className="pb-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink mb-1">
            Настройки
          </h1>
          <p className="text-base text-muted">
            Източници, филтри за изключване, тема и Gemini ключ.
          </p>
        </div>

        <button
          type="button"
          onClick={handleSaveSettings}
          disabled={saving}
          className="min-h-[44px] px-4 rounded bg-accent text-on-accent font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Запазване...</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>Запази настройките</span>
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
            <h2 className={sectionLabel}>Достъп за нови потребители</h2>
            <p className="text-sm text-muted mt-1">
              Можете да одобрявате чакащи потребители от списъка с чакащи (Waitlist).
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAdmin}
            className="min-h-[44px] px-3.5 rounded bg-ink text-surface text-sm font-bold shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            Отвори Waitlist
          </button>
        </div>
      )}

      <section className={card} aria-labelledby="st-theme">
        <div>
          <h2 id="st-theme" className={sectionLabel}>Тема</h2>
          <p className="text-sm text-muted mt-1">Светла или тъмна тема на интерфейса</p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-labelledby="st-theme">
          {([
            { id: 'light', label: 'Светла', icon: <Sun className="w-4 h-4" /> },
            { id: 'dark', label: 'Тъмна', icon: <Moon className="w-4 h-4" /> },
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
              {theme === opt.id && <span className="text-sm font-medium text-muted">Активна</span>}
            </button>
          ))}
        </div>
      </section>

      <section className={card} aria-labelledby="st-sources">
        <div>
          <h2 id="st-sources" className={sectionLabel}>Източници за сканиране</h2>
          <p className="text-sm text-muted mt-1">
            Изберете платформите, които се сканират при търсене, и броя обяви от всяка.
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
            <label htmlFor="st-max" className="block text-base font-semibold text-ink">Максимум обяви на източник</label>
            <span className="text-sm text-muted">Колко обяви най-много да се извличат от всеки сайт</span>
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
            <option value={25}>25 позиции (препоръчително)</option>
            <option value={50}>50 позиции</option>
            <option value={100}>100 позиции (максимум)</option>
          </select>
        </div>
      </section>

      <section className={card} aria-labelledby="st-gemini">
        <div>
          <h2 id="st-gemini" className={sectionLabel}>Gemini</h2>
          <p className="text-sm text-muted mt-1">
            Вашият API ключ се използва за оценка на съответствието, резюмета и мотивационни писма.
          </p>
        </div>

        <div className="space-y-2">
          <label htmlFor="st-key" className="block text-base font-semibold text-ink">
            Gemini API ключ
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                id="st-key"
                type={showKey ? 'text' : 'password'}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={maskedKey ? `Активен ключ: ${maskedKey}` : 'AIzaSy... въведете вашия ключ'}
                className={`${inputCls} pr-12 font-mono`}
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                aria-label={showKey ? 'Скрий ключа' : 'Покажи ключа'}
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
              <span>Тествай ключа</span>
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
            Gemini модел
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
                  {m} {m === 'gemini-3.5-flash' ? '(препоръчителен)' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleVerifyKey}
              disabled={verifyingKey || (!apiKeyInput.trim() && !maskedKey)}
              title="Зарежда актуалните модели за въведения или записания ключ"
              className={secondaryBtn}
            >
              {verifyingKey ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>Зареди модели</span>
            </button>
          </div>
          <p className="text-sm text-muted">
            Списъкът показва реално достъпните модели за вашия акаунт в Google AI Studio.
          </p>
        </div>
      </section>

      <section className={card} aria-labelledby="st-bl-titles">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 id="st-bl-titles" className={sectionLabel}>Изключени заглавия</h2>
            <p className="text-sm text-muted mt-1">
              Обяви, чието заглавие съдържа тези термини, се прескачат автоматично
            </p>
          </div>

          <button
            type="button"
            onClick={() => setBlacklistTitles(DEFAULT_BLACKLIST_TITLES)}
            className="min-h-[44px] text-sm text-muted hover:text-ink underline self-start sm:self-auto"
          >
            Възстанови по подразбиране
          </button>
        </div>

        <div className={tagBox}>
          {blacklistTitles.map((t) => (
            <span key={t} className={tagCls}>
              <span>{t}</span>
              <button
                type="button"
                onClick={() => setBlacklistTitles(blacklistTitles.filter((item) => item !== t))}
                className={tagRemove}
                aria-label={`Премахни ${t}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}

          <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
            <input
              type="text"
              aria-label="Добави нежелана позиция"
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
              placeholder="Добави нежелана позиция (или със запетаи)..."
              className={tagInput}
            />
            {newTitle.trim() && (
              <button
                type="button"
                onClick={() => addTitleTags(newTitle)}
                aria-label="Добави"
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
          <h2 id="st-bl-companies" className={sectionLabel}>Изключени компании</h2>
          <p className="text-sm text-muted mt-1">
            Обяви от тези работодатели няма да бъдат записвани в каталога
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
                aria-label={`Премахни ${c}`}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}

          <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
            <input
              type="text"
              aria-label="Добави компания за изключване"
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
              placeholder="Добави компания за изключване..."
              className={tagInput}
            />
            {newCompany.trim() && (
              <button
                type="button"
                onClick={() => addCompanyTags(newCompany)}
                aria-label="Добави"
                className={addBtn}
              >
                <Plus className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      <section className={card} aria-labelledby="st-defaults">
        <h2 id="st-defaults" className={sectionLabel}>Параметри на търсене по подразбиране</h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="st-loc" className="block text-base font-semibold text-ink mb-1.5">
              Основна локация (България и LinkedIn)
            </label>
            <select
              id="st-loc"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className={inputCls}
            >
              <option value="Bulgaria">България (всички локации)</option>
              <option value="Sofia">София (Sofia)</option>
              <option value="Plovdiv">Пловдив (Plovdiv)</option>
              <option value="Varna">Варна (Varna)</option>
              <option value="Remote">Само дистанционно (Remote)</option>
            </select>
          </div>

          <div>
            <label htmlFor="st-remote" className="block text-base font-semibold text-ink mb-1.5">
              Дистанционна локация (Remote портали)
            </label>
            <select
              id="st-remote"
              value={remoteLocation}
              onChange={(e) => setRemoteLocation(e.target.value)}
              className={inputCls}
            >
              <option value="Worldwide">Worldwide (глобално дистанционно)</option>
              <option value="European Union">European Union (Европейски съюз)</option>
              <option value="Europe">Europe (Европа общо)</option>
              <option value="UK">UK (Великобритания)</option>
              <option value="USA">USA (САЩ)</option>
            </select>
          </div>
        </div>
      </section>
    </div>
  );
};
