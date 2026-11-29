import React, { useState, useEffect } from 'react';
import {
  Settings as SettingsIcon,
  Key,
  Cpu,
  ShieldBan,
  Building,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
  Sparkles,
  Users,
  Plus,
  X,
  Sliders,
  Globe,
  Zap,
  Rocket,
  Sun,
  Moon,
  RefreshCw,
} from 'lucide-react';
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

  return (
    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-200">
      {/* Title */}
      <div className="pb-4 border-b border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <SettingsIcon className="w-5 h-5 text-emerald-400" />
            <h1 className="text-2xl font-bold text-white tracking-tight">
              Системни Настройки &amp; Модели
            </h1>
          </div>
          <p className="text-xs text-slate-400">
            Управление на Google Gemini API ключове, модели, филтри за изключване и параметри
          </p>
        </div>

        <button
          onClick={handleSaveSettings}
          disabled={saving}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-on-accent font-bold text-xs flex items-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-50 transition"
        >
          {saving ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Запазване...</span>
            </>
          ) : (
            <>
              <Save className="w-4 h-4" />
              <span>Запази Настройките</span>
            </>
          )}
        </button>
      </div>

      {/* Notification Banner */}
      {statusMsg && (
        <div
          className={`p-4 rounded-xl border flex items-center gap-2.5 text-xs animate-in fade-in ${
            statusMsg.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
              : 'bg-red-500/10 border-red-500/30 text-red-300'
          }`}
        >
          {statusMsg.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Admin Shortcut if applicable */}
      {isWaitlistAdmin && (
        <div className="p-4 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Users className="w-5 h-5 text-indigo-400 shrink-0" />
            <div>
              <h4 className="text-xs font-bold text-white">Администраторски Панел за Достъп</h4>
              <p className="text-[11px] text-indigo-300/80">
                Вие имате права за одобряване на чакащи потребители от списъка с чакащи (Waitlist).
              </p>
            </div>
          </div>
          <button
            onClick={onOpenAdmin}
            className="px-3 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-400 text-white text-xs font-bold transition shrink-0"
          >
            Отвори Waitlist Admin
          </button>
        </div>
      )}

      {/* UI Mode Selection Card */}
      <div className="p-6 sm:p-8 rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-5">
        <div className="flex items-center gap-2.5">
          <Sliders className="w-5 h-5 text-blue-400" />
          <div>
            <h3 className="text-sm font-bold text-white">Режим на Интерфейса (UI Experience)</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Изберете между олекотен работен изглед или пълен аналитичен център
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Simple Mode Option */}
          <div
            onClick={() => setCurrentUIMode('simple')}
            className={`p-5 rounded-xl border cursor-pointer transition-all ${
              currentUIMode === 'simple'
                ? 'bg-blue-600/15 border-blue-500/60 shadow-lg shadow-blue-500/10'
                : 'bg-slate-950/60 border-slate-800 hover:border-slate-700 opacity-75'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Zap className="w-4 h-4 text-blue-400" />
                <span>⚡ Опростен режим</span>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                Препоръчителен
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Обединен екран за Търсене &amp; Обяви с интелигентни тагове, чист вертикален списък и AI Progress Bar. Скрива аналитичните табове за максимална бързина и фокус.
            </p>
          </div>

          {/* Pro Mode Option */}
          <div
            onClick={() => setCurrentUIMode('pro')}
            className={`p-5 rounded-xl border cursor-pointer transition-all ${
              currentUIMode === 'pro'
                ? 'bg-indigo-600/15 border-indigo-500/60 shadow-lg shadow-indigo-500/10'
                : 'bg-slate-950/60 border-slate-800 hover:border-slate-700 opacity-75'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Rocket className="w-4 h-4 text-indigo-400" />
                <span>🚀 Професионален режим</span>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                Пълен стек
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Всички 6 екрана: Kanban табло с drag-and-drop статуси, търсачка с жив терминал за логове, подробен пазарен анализ и кариерен роудмап.
            </p>
          </div>
        </div>
      </div>

      {/* Theme Selection Card */}
      <div className="p-6 sm:p-8 rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-5">
        <div className="flex items-center gap-2.5">
          <Sun className="w-5 h-5 text-amber-400" />
          <div>
            <h3 className="text-sm font-bold text-white">Тема на Интерфейса (Appearance)</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Превключвайте между нощна тъмна тема или пастелна морска ментова (Seafoam) тема
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Dark Mode Option */}
          <div
            onClick={() => setTheme('dark')}
            className={`p-5 rounded-xl border cursor-pointer transition-all ${
              theme === 'dark'
                ? 'bg-emerald-600/15 border-emerald-500/60 shadow-lg shadow-emerald-500/10 ring-1 ring-emerald-500/30'
                : 'bg-slate-950/60 border-slate-800 hover:border-slate-700 opacity-75'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Moon className="w-4 h-4 text-emerald-400" />
                <span>🌙 Midnight Aurora (Тъмна)</span>
              </div>
              {theme === 'dark' && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                  Активна
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Дълбоки графитени и нощни тонове с неонови смарагдови акценти. Перфектна за работа на слаба светлина.
            </p>
          </div>

          {/* Light Seafoam Option */}
          <div
            onClick={() => setTheme('light')}
            className={`p-5 rounded-xl border cursor-pointer transition-all ${
              theme === 'light'
                ? 'bg-teal-600/15 border-teal-500/60 shadow-lg shadow-teal-500/10 ring-1 ring-teal-500/30'
                : 'bg-slate-950/60 border-slate-800 hover:border-slate-700 opacity-75'
            }`}
          >
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2 text-white font-bold text-sm">
                <Sun className="w-4 h-4 text-amber-400" />
                <span>☀️ Seafoam Pastel (Светла)</span>
              </div>
              {theme === 'light' && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-teal-500/20 text-teal-300 border border-teal-500/30">
                  Активна
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Мек пастелен ментово-зелен оттенък без агресивно бяло, с отлична четливост и контраст през деня.
            </p>
          </div>
        </div>
      </div>

      {/* Global Platforms & Limits Card */}
      <div className="p-6 sm:p-8 rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-6">
        <div className="flex items-center gap-2.5">
          <Globe className="w-5 h-5 text-teal-400" />
          <div>
            <h3 className="text-sm font-bold text-white">Платформи за Търсене &amp; Лимити</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Настройте източниците, които се сканират при търсене, и броя обяви от всяко място
            </p>
          </div>
        </div>

        {/* Platforms Checkboxes */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[
            { id: 'dev_bg', label: 'DEV.BG' },
            { id: 'jobs_bg', label: 'JOBS.BG' },
            { id: 'linkedin', label: 'LinkedIn' },
            { id: 'euremotejobs', label: 'EU Remote Jobs' },
            { id: 'hackernews', label: 'Hacker News' },
          ].map((platform) => {
            const isChecked = activeSources.some((s) => s.replace('.', '_') === platform.id);
            return (
              <label
                key={platform.id}
                className={`p-3 rounded-xl border flex items-center gap-3 cursor-pointer transition-all ${
                  isChecked
                    ? 'bg-teal-500/10 border-teal-500/30 text-white'
                    : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:border-slate-700'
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
                  className="rounded bg-slate-900 border-slate-700 text-teal-500 focus:ring-0"
                />
                <span className="text-xs font-semibold">{platform.label}</span>
              </label>
            );
          })}
        </div>

        {/* Limit Dropdown */}
        <div className="pt-2 border-t border-slate-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="block text-xs font-medium text-slate-300">Лимит обяви на платформа</span>
            <span className="text-[11px] text-slate-500">Колко обяви максимално да извлича скраперът от всеки сайт</span>
          </div>
          <select
            value={maxJobsPerSource}
            onChange={(e) => {
              const val = Number(e.target.value);
              setMaxJobsPerSource(val);
              localStorage.setItem('jf_max_jobs_per_source', String(val));
            }}
            className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-teal-500 transition min-w-[160px]"
          >
            <option value={25}>25 позиции (Препоръчително)</option>
            <option value={50}>50 позиции</option>
            <option value={100}>100 позиции (Максимум)</option>
          </select>
        </div>
      </div>

      {/* Gemini AI Settings Card */}
      <div className="p-6 sm:p-8 rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Key className="w-5 h-5 text-emerald-400" />
            <div>
              <h3 className="text-sm font-bold text-white">Google Gemini API Ключ &amp; Интелигентност</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Използва се за оценка на съответствието, AI резюмета и генерация на мотивационни писма
              </p>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-[10px] text-emerald-400 font-mono">
            BYOK (Bring Your Own Key)
          </span>
        </div>

        {/* API Key Input */}
        <div className="space-y-2">
          <label className="block text-xs font-medium text-slate-300">
            Gemini API Key
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <input
                type={showKey ? 'text' : 'password'}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={maskedKey ? `Активен ключ: ${maskedKey}` : 'AIzaSy... въведете вашия ключ'}
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder-slate-500 text-xs focus:outline-none focus:border-emerald-500 font-mono transition"
              />
              <button
                type="button"
                onClick={() => setShowKey(!showKey)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white transition"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <button
              type="button"
              onClick={handleVerifyKey}
              disabled={verifyingKey || (!apiKeyInput.trim() && !maskedKey)}
              className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-40 shrink-0"
            >
              {verifyingKey ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-teal-400" />
              )}
              <span>Тествай ключа</span>
            </button>
          </div>

          {keyValidationStatus && (
            <div
              className={`p-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                keyValidationStatus.valid
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/10 border-red-500/30 text-red-300'
              }`}
            >
              {keyValidationStatus.valid ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
              )}
              <span>{keyValidationStatus.message}</span>
            </div>
          )}
        </div>

        {/* Model Selection Dropdown */}
        <div className="pt-4 border-t border-slate-800/80 space-y-2">
          <label className="block text-xs font-medium text-slate-300 flex items-center gap-1.5">
            <Cpu className="w-4 h-4 text-teal-400" />
            <span>Избор на Gemini Модел за Анализ</span>
          </label>
          <div className="flex gap-2">
            <select
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs font-mono focus:outline-none focus:border-emerald-500 transition"
            >
              {availableModels.map((m) => (
                <option key={m} value={m} className="bg-slate-900 text-white">
                  {m} {m === 'gemini-3.5-flash' ? '(Препоръчителен - бърз & точен)' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleVerifyKey}
              disabled={verifyingKey || (!apiKeyInput.trim() && !maskedKey)}
              title="Зарежда актуалните модели за въведения или записания ключ"
              className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-40 shrink-0"
            >
              {verifyingKey ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5 text-teal-400" />
              )}
              <span>Зареди модели</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Списъкът показва реално достъпните модели за вашия акаунт в Google AI Studio.
          </p>
        </div>
      </div>

      {/* Blacklist Job Titles Card */}
      <div className="p-6 sm:p-8 rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <ShieldBan className="w-5 h-5 text-red-400" />
            <div>
              <h3 className="text-sm font-bold text-white">Черен Списък на Заглавия (Blacklist Titles)</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Обяви, чието заглавие съдържа тези термини, се прескачат автоматично
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setBlacklistTitles(DEFAULT_BLACKLIST_TITLES)}
            className="text-xs text-slate-400 hover:text-white underline transition self-start sm:self-auto"
          >
            Възстанови по подразбиране
          </button>
        </div>

        <div className="flex flex-wrap gap-2 p-3.5 rounded-xl bg-slate-950 border border-slate-800 min-h-[50px] items-center">
          {blacklistTitles.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-500/10 border border-red-500/25 text-red-300 text-xs font-medium"
            >
              <span>{t}</span>
              <button
                type="button"
                onClick={() => setBlacklistTitles(blacklistTitles.filter((item) => item !== t))}
                className="hover:text-white transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}

          <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
            <input
              type="text"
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
              placeholder="+ Добави нежелана позиция (или със запетаи)..."
              className="bg-transparent border-none text-xs text-white placeholder-slate-500 outline-none w-full px-1"
            />
            {newTitle.trim() && (
              <button
                type="button"
                onClick={() => addTitleTags(newTitle)}
                className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-red-400 transition shrink-0"
              >
                <Plus className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Blacklist Companies Card */}
      <div className="p-6 sm:p-8 rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-4">
        <div className="flex items-center gap-2.5">
          <Building className="w-5 h-5 text-amber-400" />
          <div>
            <h3 className="text-sm font-bold text-white">Черен Списък на Компании (Blacklist Companies)</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Обяви от тези работодатели няма да бъдат записвани в каталога
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 p-3.5 rounded-xl bg-slate-950 border border-slate-800 min-h-[50px] items-center">
          {blacklistCompanies.map((c) => (
            <span
              key={c}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-500/10 border border-amber-500/25 text-amber-300 text-xs font-medium"
            >
              <span>{c}</span>
              <button
                type="button"
                onClick={() => setBlacklistCompanies(blacklistCompanies.filter((item) => item !== c))}
                className="hover:text-white transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}

          <div className="flex items-center gap-1.5 flex-1 min-w-[200px]">
            <input
              type="text"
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
              placeholder="+ Добави компания за изключване..."
              className="bg-transparent border-none text-xs text-white placeholder-slate-500 outline-none w-full px-1"
            />
            {newCompany.trim() && (
              <button
                type="button"
                onClick={() => addCompanyTags(newCompany)}
                className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-amber-400 transition shrink-0"
              >
                <Plus className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Search Defaults */}
      <div className="p-6 sm:p-8 rounded-2xl bg-slate-900/40 border border-slate-800/80 space-y-4">
        <h3 className="text-sm font-bold text-white flex items-center gap-2">
          <Sliders className="w-4 h-4 text-emerald-400" />
          <span>Параметри на Търсене по Подразбиране</span>
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Основна локация (България &amp; LinkedIn)
            </label>
            <select
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-emerald-500 transition"
            >
              <option value="Bulgaria">България (Всички локации)</option>
              <option value="Sofia">София (Sofia)</option>
              <option value="Plovdiv">Пловдив (Plovdiv)</option>
              <option value="Varna">Варна (Varna)</option>
              <option value="Remote">Само Дистанционно (Remote)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Дистанционна локация (Remote портали)
            </label>
            <select
              value={remoteLocation}
              onChange={(e) => setRemoteLocation(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white text-xs focus:outline-none focus:border-emerald-500 transition"
            >
              <option value="Worldwide">Worldwide (Глобално дистанционно)</option>
              <option value="European Union">European Union (Европейски съюз)</option>
              <option value="Europe">Europe (Европа общо)</option>
              <option value="UK">UK (Великобритания)</option>
              <option value="USA">USA (САЩ)</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
};
