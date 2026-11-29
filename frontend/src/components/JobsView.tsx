import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { Job, ApplicationStatus } from '../types';
import { apiStartSearch, apiGetSearchStatus, apiUpdateSettings } from '../lib/api';
import { supabase } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';
import { AiKeywordHelper } from './AiKeywordHelper';
import { useToast } from '../context/ToastContext';
import { JobDetail, JobRow, SourceOptions } from './JobDetail';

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

const TAGS_KEY = 'jf_simple_tags';
const DEFAULT_SOURCES = ['dev_bg', 'jobs_bg', 'linkedin', 'euremotejobs'];
const PAGE_SIZE = 25;
const REMOTE_WORDS = ['remote', 'дистанцион', 'wfh', 'вкъщи', 'хибридно', 'hybrid'];

const stripEmoji = (s: string) => s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '').trim();

const jobTime = (j: Job) => Date.parse(j.posted_date || '') || Date.parse(j.scraped_at || '') || 0;

const isRemote = (j: Job) => {
  const text = `${j.location || ''} ${j.title || ''}`.toLowerCase();
  return REMOTE_WORDS.some((w) => text.includes(w));
};

// A job matches the keyword tags if any tag appears in its text (as the old list view did).
const matchesTags = (j: Job, tags: string[]) => {
  if (tags.length === 0) return true;
  const text = [j.title, j.company, j.search_keyword, j.description, ...(j.matched_skills ?? []), ...(j.missing_skills ?? [])]
    .join(' ')
    .toLowerCase();
  return tags.some((t) => text.includes(t.toLowerCase()));
};

const loadTags = (): string[] => {
  try {
    const saved = localStorage.getItem(TAGS_KEY);
    return saved ? JSON.parse(saved) : [];
  } catch {
    return [];
  }
};

const toggleClass = (on: boolean) =>
  `min-h-[44px] rounded border px-3.5 text-[15px] font-semibold ${
    on ? 'border-ink bg-ink text-surface' : 'border-muted/70 bg-surface hover:bg-subtle'
  }`;

const selectClass =
  'min-h-[44px] rounded border border-muted/70 bg-surface px-3.5 text-[15px] font-semibold text-ink hover:bg-subtle';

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
  const { showSuccess, showError } = useToast();
  const { user } = useAuth();
  const [helperOpen, setHelperOpen] = useState(false);
  const [profile, setProfile] = useState<{ current_title?: string; current_skills?: string[] }>({});

  const [tags, setTags] = useState<string[]>(loadTags);
  const [input, setInput] = useState('');

  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLine, setStatusLine] = useState('');
  const timers = useRef<{ poll?: ReturnType<typeof setInterval>; failsafe?: ReturnType<typeof setTimeout> }>({});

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

  useEffect(
    () => () => {
      clearInterval(timers.current.poll);
      clearTimeout(timers.current.failsafe);
    },
    []
  );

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
      localStorage.setItem(TAGS_KEY, JSON.stringify(next));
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
      const payload: { search_keywords: string[]; blacklist_title?: string[] } = { search_keywords: merged };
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
      await apiUpdateSettings(payload, authToken);
      showSuccess('Добавих избраните предложения.');
    } catch {
      showError('Думите са добавени, но не успях да ги запиша в профила.');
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
      setStatusLine('Добави поне една ключова дума (напр. длъжност или технология), за да сканираш, или поискай помощ от AI.');
      document.getElementById('jobs-keywords')?.focus();
      return;
    }

    // Keep the account's keywords in sync (the backend and market stats read them).
    apiUpdateSettings({ search_keywords: keywords }, authToken).catch(() => {});

    setScanning(true);
    setProgress(0);
    setStatusLine('Стартирам сканирането…');

    try {
      const { task_id } = await apiStartSearch(
        {
          sources: activeSources && activeSources.length > 0 ? activeSources : DEFAULT_SOURCES,
          keywords,
          max_jobs: Number(maxJobsPerSource) || 25,
          clear_new: false,
        },
        authToken
      );

      let lastFound = 0;
      let errors = 0;
      let finished = false;

      const finish = (message: string, ok: boolean) => {
        if (finished) return;
        finished = true;
        clearInterval(timers.current.poll);
        clearTimeout(timers.current.failsafe);
        setStatusLine(message);
        setScanning(false);
        onRefresh();
        setTimeout(onRefresh, 1500);
        if (ok) showSuccess('Сканирането приключи.');
        else showError(message);
      };

      timers.current.poll = setInterval(async () => {
        try {
          const res = await apiGetSearchStatus(task_id, authToken);
          errors = 0;
          if (res.logs?.length) setStatusLine(stripEmoji(res.logs[res.logs.length - 1]));
          if (typeof res.progress === 'number') setProgress(Math.round(res.progress));
          if ((res.jobs_found || 0) > lastFound) {
            lastFound = res.jobs_found;
            onRefresh();
          }
          if (res.status === 'completed') finish('Сканирането приключи.', true);
          else if (res.status === 'failed')
            finish(`Сканирането спря с грешка${res.error ? `: ${stripEmoji(res.error)}` : '.'}`, false);
        } catch {
          errors += 1;
          if (errors >= 6) finish('Връзката прекъсна. Показвам наличните обяви.', false);
        }
      }, 2000);

      timers.current.failsafe = setTimeout(
        () => finish('Сканирането отне твърде дълго. Показвам намерените обяви.', true),
        240000
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Неуспешно стартиране.';
      setStatusLine(`Грешка: ${stripEmoji(msg)}`);
      showError(`Сканирането не стартира: ${msg}`);
      setScanning(false);
    }
  };

  const newJobs = useMemo(() => jobs.filter((j) => (j.status || 'new') === 'new'), [jobs]);

  const sources = useMemo(
    () => Array.from(new Set(newJobs.map((j) => j.source).filter(Boolean))).sort(),
    [newJobs]
  );

  const list = useMemo(() => {
    const filtered = newJobs.filter(
      (j) =>
        (!onlyRemote || isRemote(j)) &&
        (!onlySalary || !!j.salary) &&
        (source === 'all' || j.source === source) &&
        (minScore === 0 || (j.match_score ?? 0) >= minScore) &&
        matchesTags(j, tags)
    );
    return filtered.sort((a, b) =>
      sort === 'newest'
        ? jobTime(b) - jobTime(a)
        : (b.match_score ?? -1) - (a.match_score ?? -1)
    );
  }, [newJobs, onlyRemote, onlySalary, source, minScore, sort, tags]);

  // Back to the first page whenever the list definition changes
  const listKey = `${onlyRemote}|${onlySalary}|${source}|${minScore}|${sort}|${tags.join(',')}`;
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
    setVisible(PAGE_SIZE);
  };

  // On phones the detail is a full-screen dialog: move focus into it when it opens.
  const mobileDialog = !wide && Boolean(picked);
  useEffect(() => {
    if (mobileDialog) backRef.current?.focus();
  }, [mobileDialog, picked?.id]);

  const hasFilters = onlyRemote || onlySalary || source !== 'all' || minScore > 0 || tags.length > 0;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 font-sans text-ink">
      <div className="flex flex-none flex-wrap items-center gap-3">
        <div className="flex min-h-[48px] flex-[1_1_420px] flex-wrap items-center gap-2 rounded-lg border border-muted/70 bg-surface px-3.5 py-1.5 focus-within:border-ink focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ink">
          <Search aria-hidden="true" className="h-[18px] w-[18px] flex-none text-muted" />
          {tags.map((tag, i) => (
            <span key={tag} className="flex items-center gap-0.5 rounded bg-subtle pl-2.5 text-[15px] font-semibold">
              {tag}
              <button
                type="button"
                onClick={() => saveTags(tags.filter((_, k) => k !== i))}
                aria-label={`Премахни ${tag}`}
                className="flex h-8 w-8 items-center justify-center rounded text-muted hover:text-ink"
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>
            </span>
          ))}
          <label htmlFor="jobs-keywords" className="sr-only">
            Ключови думи
          </label>
          <input
            id="jobs-keywords"
            type="text"
            value={input}
            onChange={handleChange}
            onKeyDown={handleKeyDown}
            placeholder="Добави ключова дума…"
            className="min-h-[32px] min-w-0 flex-[1_1_160px] bg-transparent placeholder:text-muted focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={startScan}
          disabled={scanning}
          className="min-h-[48px] rounded-lg bg-ink px-5 font-bold text-surface hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-70"
        >
          {scanning ? `Сканирам… ${progress}%` : 'Сканирай за нови обяви'}
        </button>
        <button
          type="button"
          onClick={openHelper}
          className="min-h-[48px] rounded-lg border border-muted/70 bg-surface px-5 font-bold text-ink hover:bg-subtle"
        >
          Помощ от AI
        </button>
      </div>

      {statusLine && (
        <p role="status" className="flex flex-none items-center gap-3 text-sm text-muted">
          <span className="truncate">{statusLine}</span>
          {tags.length === 0 && !scanning && (
            <button
              type="button"
              onClick={openHelper}
              className="min-h-[44px] flex-none font-semibold text-ink underline underline-offset-[3px]"
            >
              Помощ от AI
            </button>
          )}
        </p>
      )}

      <AiKeywordHelper
        open={helperOpen}
        onClose={() => setHelperOpen(false)}
        authToken={authToken}
        profile={profile}
        onAdd={handleHelperAdd}
      />

      <div className="flex flex-none flex-wrap items-center gap-2">
        <button type="button" aria-pressed={onlyRemote} onClick={() => setOnlyRemote((v) => !v)} className={toggleClass(onlyRemote)}>
          Remote
        </button>
        <button type="button" aria-pressed={onlySalary} onClick={() => setOnlySalary((v) => !v)} className={toggleClass(onlySalary)}>
          Със заплата
        </button>
        <select aria-label="Източник" value={source} onChange={(e) => setSource(e.target.value)} className={selectClass}>
          <SourceOptions sources={sources} />
        </select>
        <select
          aria-label="Съвпадение"
          value={minScore}
          onChange={(e) => setMinScore(Number(e.target.value))}
          className={selectClass}
        >
          <option value={0}>Съвпадение: всички</option>
          <option value={80}>Съвпадение: ≥80</option>
          <option value={60}>Съвпадение: ≥60</option>
        </select>
      </div>

      <div className="flex min-h-0 flex-1 gap-6">
        <section
          aria-label="Списък с обяви"
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto rounded-lg border border-line bg-surface lg:flex-[1_1_0%]"
        >
          <div className="flex min-h-[52px] flex-none items-center justify-between gap-3 px-4">
            <h2 className="text-[15px] font-bold">
              <span className="font-mono">{list.length}</span> нови обяви
            </h2>
            <select
              aria-label="Подреждане"
              value={sort}
              onChange={(e) => setSort(e.target.value as 'score' | 'newest')}
              className="min-h-[44px] rounded bg-transparent px-2.5 text-sm font-semibold text-muted hover:bg-subtle"
            >
              <option value="score">По съвпадение</option>
              <option value="newest">Най-нови</option>
            </select>
          </div>

          {shown.map((job) => (
            <JobRow key={job.id} job={job} selected={job.id === selectedJob?.id} onSelect={select} />
          ))}

          {list.length > visible && (
            <button
              type="button"
              onClick={() => setVisible((v) => v + PAGE_SIZE)}
              className="min-h-[48px] w-full flex-none border-t border-line font-semibold text-muted hover:bg-subtle"
            >
              Покажи още {Math.min(PAGE_SIZE, list.length - visible)}
            </button>
          )}

          {list.length === 0 && (
            <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-4 text-sm text-muted">
              {loading && newJobs.length === 0 ? (
                <span>Зареждам обявите…</span>
              ) : hasFilters && newJobs.length > 0 ? (
                <>
                  <span>Няма обяви по тези филтри и ключови думи.</span>
                  <button type="button" onClick={clearFilters} className="min-h-[44px] font-semibold text-ink underline underline-offset-[3px]">
                    Изчисти филтрите
                  </button>
                </>
              ) : (
                <>
                  <span>Няма нови обяви. Сканирай за нови.</span>
                  <button
                    type="button"
                    onClick={startScan}
                    disabled={scanning}
                    className="min-h-[44px] font-semibold text-ink underline underline-offset-[3px] disabled:opacity-60"
                  >
                    Сканирай
                  </button>
                </>
              )}
            </div>
          )}
        </section>

        <div
          className={`fixed inset-0 z-40 overflow-y-auto bg-bg lg:static lg:z-auto lg:block lg:min-h-0 lg:min-w-0 lg:flex-[2.2_1_0%] lg:rounded-lg lg:border lg:border-line lg:bg-surface ${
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
            <p className="p-8 text-sm text-muted">Избери обява от списъка.</p>
          )}
        </div>
      </div>
    </div>
  );
};
