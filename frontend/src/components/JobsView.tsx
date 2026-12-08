import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Job, ApplicationStatus } from '../types';
import { apiStartSearch, apiGetSearchStatus, apiUpdateSettings } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { AiKeywordHelper } from './AiKeywordHelper';
import { useToast } from '../context/ToastContext';
import { JobDetail, JobRow, SourceOptions } from './JobDetail';
import { useT } from '../i18n';
import { jobsStrings } from '../i18n/strings/jobs';

interface JobsViewProps {
  jobs: Job[];
  loading: boolean;
  onRefresh: () => void;
  onStatusChange: (jobId: string | number, status: ApplicationStatus) => void;
  authToken?: string | null;
  activeSources?: string[];
  maxJobsPerSource?: number;
  selectedJobId?: string | number | null;
  onSelectedJobChange?: (id: string | number | null) => void;
  onCoverLetter?: (jobId: string | number, coverLetter: string) => void;
  onDelete?: (jobId: string | number) => void;
}

const TAGS_PREFIX = 'jf_simple_tags';
const tagsKey = (uid?: string) => `${TAGS_PREFIX}:${uid || 'anon'}`;
const DEFAULT_SOURCES = [
  'dev_bg',
  'jobs_bg',
  'linkedin',
  'euremotejobs',
  'hackernews',
  'himalayas',
  'remoteok',
  'weworkremotely',
];
const PAGE_SIZE = 25;
const REMOTE_WORDS = ['remote', '\u0434\u0438\u0441\u0442\u0430\u043d\u0446\u0438\u043e\u043d', 'wfh', '\u0432\u043a\u044a\u0449\u0438', '\u0445\u0438\u0431\u0440\u0438\u0434\u043d\u043e', 'hybrid'];

const stripEmoji = (s: string) => s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').trim();

const jobTime = (j: Job) => Date.parse(j.posted_date || '') || Date.parse(j.scraped_at || '') || 0;

const isRemote = (j: Job) => {
  const text = `${j.location || ''} ${j.title || ''}`.toLowerCase();
  return REMOTE_WORDS.some((w) => text.includes(w));
};

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Match at word boundaries so "uber" does not match "Kubernetes" and "AI" does not match "email".
const termMatches = (text: string, term: string): boolean => {
  const clean = term.trim().toLowerCase();
  if (!clean) return true;
  const startsWord = /[\p{L}\p{N}_]/u.test(clean[0]);
  const endsWord = /[\p{L}\p{N}_]/u.test(clean[clean.length - 1]);
  const prefix = startsWord ? '(?<![\\p{L}\\p{N}_])' : '';
  const suffix = endsWord && clean.length <= 3 ? '(?![\\p{L}\\p{N}_])' : '';
  return new RegExp(`${prefix}${escapeRegex(clean)}${suffix}`, 'iu').test(text);
};

const searchableText = (j: Job) =>
  [j.title, j.company, j.location, j.search_keyword, j.description, ...(j.matched_skills ?? []), ...(j.missing_skills ?? [])]
    .join(' ');

// A job matches the keyword tags if any tag matches on a word boundary.
const matchesTags = (j: Job, tags: string[]) => {
  if (tags.length === 0) return true;
  const text = searchableText(j);
  return tags.some((t) => termMatches(text, t));
};

// Live prefix/word match for whatever the user is currently typing in the single search box.
const matchesInput = (j: Job, query: string) => {
  const terms = query.trim().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const text = searchableText(j);
  return terms.every((term) => termMatches(text, term));
};

const loadTags = (uid?: string): string[] => {
  try {
    const saved = localStorage.getItem(tagsKey(uid));
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
};

const toggleClass = (on: boolean) =>
  `min-h-[40px] rounded-lg border px-3 text-sm font-semibold ui-interactive ${
    on ? 'border-ink bg-ink text-surface' : 'border-line bg-surface text-ink hover:bg-subtle'
  }`;

const selectClass =
  'min-h-[40px] rounded-lg border border-line bg-surface px-3 text-sm font-semibold text-ink hover:bg-subtle ui-interactive';

export const JobsView: React.FC<JobsViewProps> = ({
  jobs,
  loading,
  onRefresh,
  onStatusChange,
  authToken,
  activeSources,
  maxJobsPerSource = 25,
  selectedJobId,
  onSelectedJobChange,
  onCoverLetter,
  onDelete,
}) => {
  const t = useT(jobsStrings);
  const { showSuccess, showError } = useToast();
  const { user } = useAuth();
  const [helperOpen, setHelperOpen] = useState(false);
  const [profile, setProfile] = useState<{ current_title?: string; current_skills?: string[] }>({});

  const [tags, setTags] = useState<string[]>(() => loadTags(user?.id));
  const [input, setInput] = useState('');

  const [clearOld, setClearOld] = useState(false);
  const [loadingSaved, setLoadingSaved] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLine, setStatusLine] = useState('');
  const timers = useRef<{
    poll?: ReturnType<typeof setTimeout>;
    failsafe?: ReturnType<typeof setTimeout>;
    postRefresh?: ReturnType<typeof setTimeout>;
  }>({});
  const mountedRef = useRef(true);
  const tokenRef = useRef<string | null | undefined>(authToken);
  useEffect(() => {
    tokenRef.current = authToken;
  }, [authToken]);

  const [includeAllStages, setIncludeAllStages] = useState(false);
  const [onlyRemote, setOnlyRemote] = useState(false);
  const [onlySalary, setOnlySalary] = useState(false);
  const [source, setSource] = useState('all');
  const [minScore, setMinScore] = useState(0);
  const [sort, setSort] = useState<'score' | 'newest'>('score');
  const [visible, setVisible] = useState(PAGE_SIZE);

  const [localSelected, setLocalSelected] = useState<string | number | null>(null);
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  const backRef = useRef<HTMLButtonElement>(null);
  const selectedId = selectedJobId !== undefined ? selectedJobId : localSelected;
  const select = (id: string | number | null) => {
    setLocalSelected(id);
    onSelectedJobChange?.(id);
  };

  useEffect(() => {
    mountedRef.current = true;
    const activeTimers = timers.current;
    return () => {
      mountedRef.current = false;
      clearTimeout(activeTimers.poll);
      clearTimeout(activeTimers.failsafe);
      clearTimeout(activeTimers.postRefresh);
    };
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setWide(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (selectedId == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !window.matchMedia('(min-width: 1024px)').matches) {
        setLocalSelected(null);
        onSelectedJobChange?.(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId, onSelectedJobChange]);

  const saveTags = (next: string[]) => {
    setTags(next);
    try {
      localStorage.setItem(tagsKey(user?.id), JSON.stringify(next));
    } catch {
      /* storage unavailable */
    }
  };

  const addTags = (raw: string) => {
    const next = [...tags];
    raw
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .forEach((t) => {
        if (!next.some((x) => x.toLowerCase() === t.toLowerCase())) next.push(t);
      });
    if (next.length !== tags.length) saveTags(next);
    setInput('');
    return next;
  };

  const openHelper = () => {
    setHelperOpen(true);
    if (!user) return;
    supabase
      .from('user_settings')
      .select('profile_data')
      .eq('user_id', user.id)
      .limit(1)
      .then(({ data }) => {
        const p = data?.[0]?.profile_data;
        if (p) setProfile({ current_title: p.current_title, current_skills: p.current_skills });
      });
  };

  const handleHelperAdd = async (keywords: string[], excludeTitles: string[]) => {
    const merge = (base: string[], extra: string[]) => {
      const out = [...base];
      extra.forEach((t) => {
        if (!out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
      });
      return out;
    };
    const merged = merge(tags, keywords);
    saveTags(merged);
    try {
      const payload: { blacklist_title?: string[] } = {};
      if (excludeTitles.length > 0) {
        // Read the stored list directly and fail loudly: a fallback default here would overwrite it.
        if (!user) throw new Error('not signed in');
        const { data, error } = await supabase
          .from('user_settings')
          .select('blacklist_titles')
          .eq('user_id', user.id)
          .limit(1);
        if (error) throw error;
        const current = Array.isArray(data?.[0]?.blacklist_titles) ? (data[0].blacklist_titles as string[]) : [];
        payload.blacklist_title = merge(current, excludeTitles);
      }
      if (payload.blacklist_title) await apiUpdateSettings(payload, authToken);
      showSuccess(t('toastAdded'));
    } catch {
      showError(t('toastAddedNotSaved'));
    }
  };

  const loadFromSettings = async () => {
    if (loadingSaved) return;
    setLoadingSaved(true);
    try {
      // Read the stored list directly and fail loudly: a fallback default must never be treated as data.
      if (!user) throw new Error('not signed in');
      const { data, error } = await supabase.from('user_settings').select('keywords').eq('user_id', user.id).limit(1);
      if (error) throw error;
      const saved = Array.isArray(data?.[0]?.keywords) ? (data[0].keywords as string[]) : [];
      const next = [...tags];
      saved.forEach((k) => {
        const kw = String(k).trim();
        if (kw && !next.some((x) => x.toLowerCase() === kw.toLowerCase())) next.push(kw);
      });
      const added = next.length - tags.length;
      if (added > 0) {
        saveTags(next);
        showSuccess(t('loadAdded', { n: added }));
      } else {
        showSuccess(t('loadNothing'));
      }
    } catch {
      showError(t('loadFailed'));
    } finally {
      setLoadingSaved(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      addTags(input);
    } else if (e.key === 'Backspace' && !input && tags.length > 0) {
      saveTags(tags.slice(0, -1));
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const v = e.target.value;
    if (v.includes(',')) addTags(v);
    else setInput(v);
  };

  const startScan = async () => {
    if (scanning) return;
    const keywords = input.trim() ? addTags(input) : tags;
    if (keywords.length === 0) {
      setStatusLine(t('needKeyword'));
      document.getElementById('jobs-keywords')?.focus();
      return;
    }

    if (clearOld) {
      const n = jobs.filter((j) => (j.status || 'new') === 'new').length;
      if (!window.confirm(t('clearConfirm', { n }))) return;
    }

    setScanning(true);
    setProgress(0);
    setStatusLine(t('scanStarting'));

    try {
      const { task_id } = await apiStartSearch(
        {
          sources: activeSources && activeSources.length > 0 ? activeSources : DEFAULT_SOURCES,
          keywords,
          max_jobs: Number(maxJobsPerSource) || 25,
          clear_new: clearOld,
        },
        tokenRef.current
      );
      if (!mountedRef.current) return;

      let lastFound = 0;
      let errors = 0;
      let finished = false;

      const finish = (message: string, ok: boolean) => {
        if (finished) return;
        finished = true;
        clearTimeout(timers.current.poll);
        clearTimeout(timers.current.failsafe);
        if (!mountedRef.current) return;
        setStatusLine(message);
        setScanning(false);
        onRefresh();
        clearTimeout(timers.current.postRefresh);
        timers.current.postRefresh = setTimeout(onRefresh, 1500);
        if (ok) showSuccess(t('scanDone'));
        else showError(message);
      };

      const poll = async () => {
        if (finished || !mountedRef.current) return;
        try {
          const res = await apiGetSearchStatus(task_id, tokenRef.current);
          if (finished || !mountedRef.current) return;
          errors = 0;
          if (res.logs?.length) setStatusLine(stripEmoji(res.logs[res.logs.length - 1]));
          if (typeof res.progress === 'number') setProgress(Math.round(res.progress));
          if ((res.jobs_found || 0) > lastFound) {
            lastFound = res.jobs_found;
            onRefresh();
          }
          if (res.status === 'completed') finish(t('scanDone'), true);
          else if (res.status === 'failed')
            finish(res.error ? t('scanFailedWith', { error: stripEmoji(res.error) }) : t('scanFailed'), false);
        } catch {
          if (finished || !mountedRef.current) return;
          errors += 1;
          if (errors >= 6) finish(t('scanLostConnection'), false);
        } finally {
          if (!finished && mountedRef.current) {
            timers.current.poll = setTimeout(poll, 2000);
          }
        }
      };

      timers.current.poll = setTimeout(poll, 2000);

      timers.current.failsafe = setTimeout(
        () => finish(t('scanTooLong'), true),
        240000
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : t('startFailed');
      setStatusLine(t('errorLine', { msg: stripEmoji(msg) }));
      showError(t('scanNotStarted', { msg }));
      setScanning(false);
    }
  };

  const newJobs = useMemo(() => jobs.filter((j) => (j.status || 'new') === 'new'), [jobs]);
  const pool = includeAllStages ? jobs : newJobs;

  const sources = useMemo(
    () => Array.from(new Set(pool.map((j) => j.source).filter(Boolean))).sort(),
    [pool]
  );

  const list = useMemo(() => {
    const filtered = pool.filter(
      (j) =>
        (!onlyRemote || isRemote(j)) &&
        (!onlySalary || !!j.salary) &&
        (source === 'all' || j.source === source) &&
        (minScore === 0 || (j.match_score ?? 0) >= minScore) &&
        matchesTags(j, tags) &&
        matchesInput(j, input)
    );
    return filtered.sort((a, b) =>
      sort === 'newest'
        ? jobTime(b) - jobTime(a)
        : (b.match_score ?? -1) - (a.match_score ?? -1)
    );
  }, [pool, onlyRemote, onlySalary, source, minScore, sort, tags, input]);

  // Back to the first page whenever the list definition changes
  const listKey = `${onlyRemote}|${onlySalary}|${source}|${minScore}|${sort}|${tags.join(',')}|${input}|${includeAllStages}`;
  const [prevListKey, setPrevListKey] = useState(listKey);
  if (prevListKey !== listKey) {
    setPrevListKey(listKey);
    setVisible(PAGE_SIZE);
  }

  const shown = list.slice(0, visible);
  const picked = selectedId != null ? jobs.find((j) => j.id === selectedId) : undefined;
  const selectedJob = picked ?? list[0];

  const handleStatus = (job: Job, status: ApplicationStatus) => {
    const idx = list.findIndex((j) => j.id === job.id);
    onStatusChange(job.id, status);
    if (idx === -1) return;
    const nextIdx = list[idx + 1] ? idx + 1 : idx - 1;
    const next = list[nextIdx] ?? null;
    if (next && nextIdx >= visible) setVisible((v) => v + PAGE_SIZE);
    select(next ? next.id : null);
  };

  const clearFilters = () => {
    setOnlyRemote(false);
    setOnlySalary(false);
    setSource('all');
    setMinScore(0);
    setInput('');
    setIncludeAllStages(false);
    saveTags([]);
    setVisible(PAGE_SIZE);
  };

  // On phones the detail is a full-screen dialog: move focus into it when it opens.
  const mobileDialog = !wide && Boolean(picked);
  useEffect(() => {
    if (mobileDialog) backRef.current?.focus();
  }, [mobileDialog, picked?.id]);

  const hasFilters =
    onlyRemote ||
    onlySalary ||
    source !== 'all' ||
    minScore > 0 ||
    tags.length > 0 ||
    input.trim().length > 0 ||
    includeAllStages;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 font-sans text-ink">
      <div className="flex flex-none flex-wrap items-center gap-2.5">
        <div className="flex min-h-[46px] flex-[1_1_380px] flex-wrap items-center gap-1.5 rounded-xl border border-line bg-surface px-3 py-1.5 transition-colors duration-200 ease-weighted focus-within:border-ink focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink">
          <Search aria-hidden="true" className="h-4 w-4 flex-none text-muted" />
          {tags.map((tag, i) => (
            <span key={tag} className="flex items-center gap-0.5 rounded-md bg-subtle pl-2.5 text-sm font-semibold">
              {tag}
              <button
                type="button"
                onClick={() => saveTags(tags.filter((_, k) => k !== i))}
                aria-label={t('removeTag', { tag })}
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted hover:text-ink ui-interactive"
              >
                <X aria-hidden="true" className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          <label htmlFor="jobs-keywords" className="sr-only">
            {t('keywords')}
          </label>
          <input
            id="jobs-keywords"
            type="text"
            value={input}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder={t('addKeyword')}
            className="min-h-[30px] min-w-0 flex-[1_1_160px] bg-transparent text-sm placeholder:text-muted focus:outline-none"
          />
          {(input || tags.length > 0) && (
            <button
              type="button"
              onClick={() => {
                setInput('');
                saveTags([]);
              }}
              aria-label={t('clearSearch')}
              className="flex h-7 w-7 flex-none items-center justify-center rounded-md text-muted hover:text-ink ui-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink"
            >
              <X aria-hidden="true" className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={startScan}
          disabled={scanning}
          className="min-h-[46px] rounded-lg bg-accent px-5 text-sm font-semibold tabular-nums text-on-accent hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-70 ui-interactive"
        >
          {scanning ? t('scanning', { n: progress }) : t('scanButton')}
        </button>
        <button
          type="button"
          onClick={openHelper}
          className="min-h-[46px] rounded-lg border border-line bg-surface px-4 text-sm font-semibold text-ink hover:bg-subtle ui-interactive"
        >
          {t('aiHelp')}
        </button>
      </div>

      {(statusLine || scanning) && (
        <div role="status" className="flex flex-none flex-col gap-1.5">
          {statusLine && (
            <div className="flex items-center gap-3 text-xs text-muted">
              <span className="truncate">{statusLine}</span>
              {tags.length === 0 && !scanning && (
                <button
                  type="button"
                  onClick={openHelper}
                  className="min-h-[32px] flex-none font-semibold text-ink underline underline-offset-[3px] ui-interactive"
                >
                  {t('aiHelp')}
                </button>
              )}
            </div>
          )}
          {scanning && (
            <div className="h-1 w-full overflow-hidden rounded-full bg-subtle">
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300 ease-weighted"
                style={{ width: `${Math.min(100, Math.max(4, progress))}%` }}
              />
            </div>
          )}
        </div>
      )}

      <AiKeywordHelper
        open={helperOpen}
        onClose={() => setHelperOpen(false)}
        authToken={authToken}
        profile={profile}
        onAdd={handleHelperAdd}
      />

      <div className="flex flex-none flex-wrap items-center gap-2">
        <button
          type="button"
          aria-pressed={includeAllStages}
          onClick={() => setIncludeAllStages((v) => !v)}
          className={toggleClass(includeAllStages)}
        >
          {t('allStages')}
        </button>
        <button type="button" aria-pressed={onlyRemote} onClick={() => setOnlyRemote((v) => !v)} className={toggleClass(onlyRemote)}>
          Remote
        </button>
        <button type="button" aria-pressed={onlySalary} onClick={() => setOnlySalary((v) => !v)} className={toggleClass(onlySalary)}>
          {t('withSalary')}
        </button>
        <select aria-label={t('sourceAria')} value={source} onChange={(e) => setSource(e.target.value)} className={selectClass}>
          <SourceOptions sources={sources} />
        </select>
        <select
          aria-label={t('matchAria')}
          value={minScore}
          onChange={(e) => setMinScore(Number(e.target.value))}
          className={selectClass}
        >
          <option value={0}>{t('matchAll')}</option>
          <option value={80}>{t('matchMin', { n: 80 })}</option>
          <option value={60}>{t('matchMin', { n: 60 })}</option>
        </select>

        <div className="ml-auto flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={loadFromSettings}
            disabled={loadingSaved}
            className="min-h-[40px] flex-none px-1 text-xs font-semibold text-muted underline underline-offset-[3px] hover:text-ink disabled:opacity-70 ui-interactive"
          >
            {t('loadFromSettings')}
          </button>
          <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-xs font-semibold text-muted hover:text-ink">
            <input
              type="checkbox"
              checked={clearOld}
              onChange={(e) => setClearOld(e.target.checked)}
              className="h-4 w-4 accent-accent"
            />
            {t('clearOld')}
          </label>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 gap-5">
        <section
          aria-label={t('jobList')}
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto rounded-xl border border-line bg-surface lg:flex-[1_1_0%]"
        >
          <div className="flex min-h-[48px] flex-none items-center justify-between gap-3 px-4">
            <h2 className="text-sm font-bold">
              <span className="font-mono tabular-nums">{list.length}</span> {includeAllStages ? t('allJobs') : t('newJobs')}
            </h2>
            <select
              aria-label={t('sortAria')}
              value={sort}
              onChange={(e) => setSort(e.target.value as 'score' | 'newest')}
              className="min-h-[38px] rounded-md bg-transparent px-2 text-xs font-semibold text-muted hover:bg-subtle hover:text-ink ui-interactive"
            >
              <option value="score">{t('sortScore')}</option>
              <option value="newest">{t('sortNewest')}</option>
            </select>
          </div>

          {loading && pool.length === 0 ? (
            <div role="status" aria-label={t('loadingJobs')} className="flex flex-col">
              {[0, 1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="flex items-center gap-4 border-t border-line px-4 py-3.5 animate-pulse">
                  <div className="flex w-10 flex-none flex-col gap-2">
                    <div className="h-5 w-8 rounded bg-subtle" />
                    <div className="h-1 w-full rounded bg-subtle" />
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="h-4 w-3/4 rounded bg-subtle" />
                    <div className="h-3.5 w-1/2 rounded bg-subtle" />
                  </div>
                  <div className="h-3.5 w-16 rounded bg-subtle" />
                </div>
              ))}
            </div>
          ) : (
            <>
              {shown.map((job) => (
                <JobRow key={job.id} job={job} selected={job.id === selectedJob?.id} onSelect={select} />
              ))}

              {list.length > visible && (
                <button
                  type="button"
                  onClick={() => setVisible((v) => v + PAGE_SIZE)}
                  className="min-h-[46px] w-full flex-none border-t border-line text-sm font-semibold text-muted hover:bg-subtle hover:text-ink ui-interactive"
                >
                  {t('showMore', { n: Math.min(PAGE_SIZE, list.length - visible) })}
                </button>
              )}

              {list.length === 0 && (
                <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-5 text-sm text-muted">
                  {hasFilters && pool.length > 0 ? (
                    <>
                      <span>{t('noJobsFilters')}</span>
                      <button type="button" onClick={clearFilters} className="min-h-[40px] font-semibold text-ink underline underline-offset-[3px] ui-interactive">
                        {t('clearFilters')}
                      </button>
                    </>
                  ) : (
                    <>
                      <span>{t('noNewJobs')}</span>
                      <button
                        type="button"
                        onClick={startScan}
                        disabled={scanning}
                        className="min-h-[40px] font-semibold text-ink underline underline-offset-[3px] disabled:opacity-60 ui-interactive"
                      >
                        {t('scan')}
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </section>

        <div
          className={`fixed inset-0 z-40 overflow-y-auto bg-bg lg:static lg:z-auto lg:block lg:min-h-0 lg:min-w-0 lg:flex-[2.2_1_0%] lg:rounded-xl lg:border lg:border-line lg:bg-surface ${
            picked ? '' : 'hidden'
          }`}
          {...(mobileDialog ? { role: 'dialog', 'aria-modal': true, 'aria-label': picked?.title } : {})}
        >
          {selectedJob ? (
            <JobDetail
              key={selectedJob.id}
              job={selectedJob}
              authToken={authToken}
              onStatus={(status) => handleStatus(selectedJob, status)}
              onBack={() => select(null)}
              backRef={backRef}
              onCoverLetter={(text) => onCoverLetter?.(selectedJob.id, text)}
              onDelete={onDelete ? () => onDelete(selectedJob.id) : undefined}
            />
          ) : (
            <p className="p-8 text-sm text-muted">{t('pickJob')}</p>
          )}
        </div>
      </div>
    </div>
  );
};
