import React, { useEffect, useRef, useState } from 'react';
import { X, Loader2, AlertCircle } from 'lucide-react';
import { apiSuggestKeywords } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { useT } from '../i18n';
import { jobsStrings } from '../i18n/strings/jobs';
import type { KeywordHelperAnswers, KeywordHelperResponse } from '../types';

interface AiKeywordHelperProps {
  open: boolean;
  onClose: () => void;
  authToken?: string | null;
  profile?: { current_title?: string; current_skills?: string[] };
  onAdd: (keywords: string[], excludeTitles: string[]) => void;
  showExclude?: boolean;
}

const EXPERIENCE = ['0-1', '1-3', '3-5', '5-10', '10+'] as const;
const MODES: { value: NonNullable<KeywordHelperAnswers['work_mode']>; label: 'modeRemote' | 'modeHybrid' | 'modeOffice' | 'modeAny' }[] = [
  { value: 'remote', label: 'modeRemote' },
  { value: 'hybrid', label: 'modeHybrid' },
  { value: 'office', label: 'modeOffice' },
  { value: 'any', label: 'modeAny' },
];

// Last questionnaire answers stay on this device only, per account, so both entry points
// (Обяви and Профил) open with what the user already told the helper.
const answersKey = (userId?: string) => `jf_ai_helper_answers:${userId ?? 'anon'}`;
const loadAnswers = (userId?: string): KeywordHelperAnswers | null => {
  try {
    const raw = localStorage.getItem(answersKey(userId));
    return raw ? (JSON.parse(raw) as KeywordHelperAnswers) : null;
  } catch {
    return null;
  }
};

const labelCls = 'block text-[13px] font-semibold uppercase tracking-wider text-muted mb-1.5';
const fieldCls =
  'w-full px-3.5 min-h-[44px] rounded bg-surface border border-muted/70 text-ink placeholder:text-muted text-base focus:border-ink';

export const AiKeywordHelper: React.FC<AiKeywordHelperProps> = ({
  open,
  onClose,
  authToken,
  profile,
  onAdd,
  showExclude = true,
}) => {
  const t = useT(jobsStrings);
  const { user } = useAuth();
  const [role, setRole] = useState('');
  const [experience, setExperience] = useState('');
  const [goal, setGoal] = useState('');
  const [likes, setLikes] = useState('');
  const [avoid, setAvoid] = useState('');
  const [mode, setMode] = useState<NonNullable<KeywordHelperAnswers['work_mode']>>('any');
  const [city, setCity] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<KeywordHelperResponse | null>(null);
  const [pickedKw, setPickedKw] = useState<Set<string>>(new Set());
  const [pickedEx, setPickedEx] = useState<Set<string>>(new Set());

  const dialogRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const reqId = useRef(0);

  // Prefill from the saved profile each time the modal opens; remember the trigger to restore focus.
  useEffect(() => {
    if (!open) return;
    trigger.current = document.activeElement as HTMLElement | null;
    const saved = loadAnswers(user?.id);
    setRole(saved?.current_role ?? profile?.current_title ?? '');
    setExperience(saved?.experience ?? '');
    setGoal(saved?.goal ?? '');
    setLikes(saved?.likes ?? (profile?.current_skills ?? []).join(', ').slice(0, 500));
    setAvoid(saved?.avoid ?? '');
    setMode(saved?.work_mode ?? 'any');
    setCity(saved?.city ?? '');
    reqId.current += 1;
    setResult(null);
    setError(null);
    setLoading(false);
    const t = setTimeout(() => firstRef.current?.focus(), 0);
    return () => {
      clearTimeout(t);
      trigger.current?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // The profile may arrive after the modal opened (Обяви loads it on open): fill only empty fields.
  useEffect(() => {
    if (!open) return;
    if (profile?.current_title) setRole((v) => v || profile.current_title || '');
    if (profile?.current_skills?.length) setLikes((v) => v || profile.current_skills!.join(', ').slice(0, 500));
  }, [open, profile?.current_title, profile?.current_skills]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'Tab' && dialogRef.current) {
        const items = dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input, select, textarea, [href]'
        );
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const answers: KeywordHelperAnswers = { work_mode: mode };
    if (role.trim()) answers.current_role = role.trim();
    if (experience) answers.experience = experience as KeywordHelperAnswers['experience'];
    if (goal.trim()) answers.goal = goal.trim();
    if (likes.trim()) answers.likes = likes.trim();
    if (avoid.trim()) answers.avoid = avoid.trim();
    if (city.trim()) answers.city = city.trim();
    try {
      localStorage.setItem(answersKey(user?.id), JSON.stringify(answers));
    } catch {
      /* storage full or blocked: prefill just won't persist */
    }
    const id = ++reqId.current;
    try {
      const res = await apiSuggestKeywords(answers, authToken);
      if (id !== reqId.current) return;
      setResult(res);
      setPickedKw(new Set(res.keywords.map((k) => k.text)));
      setPickedEx(new Set());
    } catch (err: unknown) {
      if (id !== reqId.current) return;
      setError(err instanceof Error ? err.message : t('helperFailed'));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  };

  const toggle = (set: Set<string>, setSet: (s: Set<string>) => void, text: string) => {
    const next = new Set(set);
    if (next.has(text)) next.delete(text);
    else next.add(text);
    setSet(next);
  };

  const handleAdd = () => {
    onAdd(Array.from(pickedKw), showExclude ? Array.from(pickedEx) : []);
    onClose();
  };

  const listRow = (
    id: string,
    text: string,
    reason: string,
    checked: boolean,
    onChange: () => void
  ) => (
    <li key={id}>
      <label htmlFor={id} className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded px-2 py-2 hover:bg-subtle">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          onChange={onChange}
          className="mt-0.5 h-5 w-5 flex-none accent-ink"
        />
        <span>
          <span className="block text-base font-semibold text-ink">{text}</span>
          {reason && <span className="block text-sm text-muted">{reason}</span>}
        </span>
      </label>
    </li>
  );

  const buttonPrimary =
    'min-h-[44px] px-4 rounded bg-accent text-on-accent text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';
  const buttonSecondary =
    'min-h-[44px] px-4 rounded border border-muted/70 bg-surface text-ink text-sm font-bold hover:bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/40">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-helper-title"
        className="relative w-full max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto bg-surface border border-line rounded-lg shadow-sm p-6 sm:p-8"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="absolute top-3 right-3 min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded text-muted hover:text-ink hover:bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X className="w-5 h-5" />
        </button>

        <h2 id="ai-helper-title" className="text-2xl font-extrabold tracking-tight text-ink mb-2 pr-10">
          {t('helperTitle')}
        </h2>
        <p className="text-base text-muted mb-6 leading-relaxed">
          {t('helperIntro')}
        </p>

        {error && (
          <div role="alert" className="mb-4 p-3 rounded border border-line bg-subtle text-ink text-sm flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {result ? (
          <div>
            <fieldset className="mb-4">
              <legend className={labelCls}>{t('keywords')}</legend>
              {result.keywords.length === 0 ? (
                <p className="text-sm text-muted">{t('noSuggestions')}</p>
              ) : (
                <ul>
                  {result.keywords.map((k, i) =>
                    listRow(`ai-kw-${i}`, k.text, k.reason, pickedKw.has(k.text), () =>
                      toggle(pickedKw, setPickedKw, k.text)
                    )
                  )}
                </ul>
              )}
            </fieldset>

            {showExclude && result.exclude_titles.length > 0 && (
              <fieldset className="mb-4">
                <legend className={labelCls}>{t('toAvoid')}</legend>
                <ul>
                  {result.exclude_titles.map((k, i) =>
                    listRow(`ai-ex-${i}`, k.text, k.reason, pickedEx.has(k.text), () =>
                      toggle(pickedEx, setPickedEx, k.text)
                    )
                  )}
                </ul>
              </fieldset>
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setResult(null)} className={buttonSecondary}>
                {t('back')}
              </button>
              <button
                type="button"
                onClick={handleAdd}
                disabled={pickedKw.size === 0 && pickedEx.size === 0}
                className={buttonPrimary}
              >
                {t('addSelected')}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label htmlFor="ai-role" className={labelCls}>{t('qRole')}</label>
              <input
                ref={firstRef}
                id="ai-role"
                type="text"
                maxLength={200}
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className={fieldCls}
              />
            </div>

            <div>
              <label htmlFor="ai-exp" className={labelCls}>{t('qExperience')}</label>
              <select id="ai-exp" value={experience} onChange={(e) => setExperience(e.target.value)} className={fieldCls}>
                <option value="">{t('noAnswer')}</option>
                {EXPERIENCE.map((x) => (
                  <option key={x} value={x}>{x}</option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ai-goal" className={labelCls}>{t('qGoal')}</label>
              <textarea
                id="ai-goal"
                rows={3}
                maxLength={1000}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded bg-surface border border-muted/70 text-ink placeholder:text-muted text-base focus:border-ink resize-none"
              />
            </div>

            <div>
              <label htmlFor="ai-likes" className={labelCls}>{t('qLikes')}</label>
              <input
                id="ai-likes"
                type="text"
                maxLength={500}
                value={likes}
                onChange={(e) => setLikes(e.target.value)}
                className={fieldCls}
              />
            </div>

            <div>
              <label htmlFor="ai-avoid" className={labelCls}>{t('qAvoid')}</label>
              <input
                id="ai-avoid"
                type="text"
                maxLength={500}
                value={avoid}
                onChange={(e) => setAvoid(e.target.value)}
                className={fieldCls}
              />
            </div>

            <fieldset>
              <legend className={labelCls}>{t('qFormat')}</legend>
              <div className="flex flex-wrap gap-2">
                {MODES.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    aria-pressed={mode === m.value}
                    onClick={() => setMode(m.value)}
                    className={`min-h-[44px] rounded border px-3.5 text-[15px] font-semibold ${
                      mode === m.value ? 'border-ink bg-ink text-surface' : 'border-muted/70 bg-surface text-ink hover:bg-subtle'
                    }`}
                  >
                    {t(m.label)}
                  </button>
                ))}
              </div>
            </fieldset>

            <div>
              <label htmlFor="ai-city" className={labelCls}>{t('qCity')}</label>
              <input
                id="ai-city"
                type="text"
                maxLength={100}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className={fieldCls}
              />
            </div>

            <button type="submit" disabled={loading} className={`${buttonPrimary} w-full mt-2`}>
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{t('thinking')}</span>
                </>
              ) : (
                <span>{t('suggest')}</span>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
