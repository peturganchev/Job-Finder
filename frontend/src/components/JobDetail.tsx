import React, { useState } from 'react';
import { ArrowLeft, ArrowUpRight, Check, Minus } from 'lucide-react';
import type { Job, ApplicationStatus } from '../types';
import { apiGenerateCoverLetter } from '../lib/api';
import { isSafeHttpUrl } from '../lib/url';
import { localeOf, useLang, useT, type Lang } from '../i18n';
import { jobsStrings } from '../i18n/strings/jobs';

type T = ReturnType<typeof useT<typeof jobsStrings.en>>;

const SOURCE_LABELS: Record<string, string> = {
  dev_bg: 'dev.bg',
  jobs_bg: 'jobs.bg',
  linkedin: 'LinkedIn',
  euremotejobs: 'EU Remote Jobs',
  hackernews: 'Hacker News',
  himalayas: 'Himalayas',
  remoteok: 'Remote OK',
  weworkremotely: 'We Work Remotely',
};

const STAGE_KEYS = {
  new: 'stageNew',
  saved: 'stageSaved',
  applied: 'stageApplied',
  interview: 'stageInterview',
  offer: 'stageOffer',
  rejected: 'stageRejected',
  archived: 'stageArchived',
} as const satisfies Record<ApplicationStatus, keyof typeof jobsStrings.en>;

const sourceLabel = (source: string) => SOURCE_LABELS[source] ?? source;

const relativeTime = (job: Job, t: T, lang: Lang) => {
  const ms = Date.parse(job.posted_date || '') || Date.parse(job.scraped_at || '');
  if (!ms) return job.posted_date || '';
  const minutes = Math.max(0, Math.round((Date.now() - ms) / 60000));
  if (minutes < 60) return minutes <= 1 ? t('justNow') : t('minAgo', { n: minutes });
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t('hAgo', { n: hours });
  const days = Math.round(hours / 24);
  if (days === 1) return t('yesterday');
  if (days < 30) return t('daysAgo', { n: days });
  return new Date(ms).toLocaleDateString(localeOf(lang));
};

const sourceAndTime = (job: Job, t: T, lang: Lang) => [sourceLabel(job.source), relativeTime(job, t, lang)].filter(Boolean).join(' · ');

const scoreTone = (score: number | null | undefined) =>
  score == null ? 'text-muted' : score >= 80 ? 'text-accent' : score >= 60 ? 'text-ink' : 'text-muted';

const barTone = (score: number) => (score >= 80 ? 'bg-accent' : score >= 60 ? 'bg-ink' : 'bg-muted');

const companyLine = (job: Job) => [job.company, job.location].filter(Boolean).join(' · ');

export const SourceOptions: React.FC<{ sources: string[] }> = ({ sources }) => {
  const t = useT(jobsStrings);
  return (
  <>
    <option value="all">{t('sourceAll')}</option>
    {sources.map((s) => (
      <option key={s} value={s}>
        {t('sourceOne', { name: sourceLabel(s) })}
      </option>
    ))}
  </>
  );
};

interface JobRowProps {
  job: Job;
  selected: boolean;
  onSelect: (id: string | number) => void;
}

export const JobRow: React.FC<JobRowProps> = ({ job, selected, onSelect }) => {
  const t = useT(jobsStrings);
  const { lang } = useLang();
  const score = job.match_score ?? null;
  return (
    <button
      type="button"
      onClick={() => onSelect(job.id)}
      aria-current={selected ? 'true' : undefined}
      className={`flex w-full items-center gap-4 border-t border-line px-4 py-3.5 text-left transition-colors duration-200 ease-weighted ${
        selected ? 'bg-subtle ring-1 ring-inset ring-ink/15' : 'hover:bg-subtle/70'
      }`}
    >
      <span className="flex w-10 flex-none flex-col gap-1.5">
        <span className={`font-mono text-xl font-bold tabular-nums leading-none ${scoreTone(score)}`}>
          {score ?? '—'}
        </span>
        <span aria-hidden="true" className="block h-[3px] rounded-full bg-line">
          {score != null && (
            <span
              className={`block h-[3px] rounded-full transition-[width] duration-300 ease-weighted ${barTone(score)}`}
              style={{ width: `${Math.min(100, Math.max(0, score))}%` }}
            />
          )}
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-2 min-w-0">
          {selected && <span aria-hidden="true" className="h-1.5 w-1.5 flex-none rounded-full bg-accent" />}
          <span className="truncate text-base font-semibold tracking-tight text-ink">{job.title}</span>
        </span>
        <span className="truncate text-sm text-muted">{companyLine(job)}</span>
      </span>
      <span className="flex max-w-[40%] min-w-0 flex-none flex-col items-end gap-0.5 overflow-hidden text-right">
        {job.salary && <span className="max-w-full truncate font-mono text-xs tabular-nums font-medium">{job.salary}</span>}
        <span className="max-w-full truncate text-xs text-muted">{sourceAndTime(job, t, lang)}</span>
      </span>
    </button>
  );
};

interface JobDetailProps {
  job: Job;
  authToken?: string | null;
  onStatus: (status: ApplicationStatus) => void;
  onBack: () => void;
  onCoverLetter?: (coverLetter: string) => void;
  onDelete?: () => void;
  backRef?: React.Ref<HTMLButtonElement>;
}

const sectionTitle = 'section-kicker';
const secondaryBtn =
  'min-h-[42px] rounded-lg border border-line px-4 text-sm font-semibold hover:bg-subtle disabled:opacity-60 ui-interactive';

export const JobDetail: React.FC<JobDetailProps> = ({ job, authToken, onStatus, onBack, onCoverLetter, onDelete, backRef }) => {
  const t = useT(jobsStrings);
  const { lang } = useLang();
  const [coverLetter, setCoverLetter] = useState<string | null>(job.cover_letter || null);
  const [letterOpen, setLetterOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [letterError, setLetterError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showDescription, setShowDescription] = useState(false);

  const score = job.match_score ?? null;
  const stage = job.status || 'new';
  const matched = job.matched_skills ?? [];
  const missing = job.missing_skills ?? [];

  const handleLetter = async () => {
    setLetterOpen(true);
    if (coverLetter || generating) return;
    setGenerating(true);
    setLetterError(null);
    try {
      const res = await apiGenerateCoverLetter(
        { job_id: job.id, title: job.title, company: job.company, description: job.description || '' },
        authToken
      );
      setCoverLetter(res.cover_letter);
      onCoverLetter?.(res.cover_letter);
    } catch (err: unknown) {
      setLetterError(err instanceof Error ? err.message : t('letterFailed'));
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    if (!coverLetter) return;
    try {
      await navigator.clipboard.writeText(coverLetter);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setLetterError(t('copyFailed'));
    }
  };

  return (
    <article className="flex flex-col gap-7 p-6 sm:p-8">
      <button
        ref={backRef}
        type="button"
        onClick={onBack}
        className="-ml-2 flex min-h-[44px] items-center gap-2 self-start rounded px-2 font-semibold text-muted hover:bg-subtle lg:hidden"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        {t('back')}
      </button>

      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-2">
          <div className={sectionTitle}>{sourceAndTime(job, t, lang)}</div>
          <h1 className="text-2xl sm:text-3xl font-bold leading-tight tracking-tight">{job.title}</h1>
          <div className="text-base text-muted">{companyLine(job)}</div>
          {job.salary && <div className="font-mono text-sm tabular-nums font-medium">{job.salary}</div>}
        </div>
        <div className="flex flex-none flex-col items-end gap-1.5">
          <div className={`font-mono text-5xl sm:text-6xl font-semibold tabular-nums leading-none tracking-tighter ${scoreTone(score)}`}>
            {score ?? '—'}
          </div>
          <div className="text-xs text-muted">{t('matchWithProfile')}</div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {isSafeHttpUrl(job.url) ? (
          <a
            href={job.url.trim()}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-[42px] items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent hover:opacity-90 ui-interactive"
          >
            {t('openJob')}
            <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
          </a>
        ) : (
          <button
            type="button"
            disabled
            className="flex min-h-[42px] items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent opacity-50 cursor-not-allowed"
          >
            {t('openJob')}
            <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
          </button>
        )}
        {stage === 'new' && (
          <button type="button" onClick={() => onStatus('saved')} className={secondaryBtn}>
            {t('save')}
          </button>
        )}
        {(stage === 'new' || stage === 'saved') && (
          <button type="button" onClick={() => onStatus('applied')} className={secondaryBtn}>
            {t('iApplied')}
          </button>
        )}
        <button type="button" onClick={handleLetter} aria-expanded={letterOpen} className={secondaryBtn}>
          {t('coverLetter')}
        </button>
        {stage !== 'new' && (
          <span className="px-2 text-sm text-muted">
            {t('stage')} <span className="font-semibold text-ink">{t(STAGE_KEYS[stage])}</span>
          </span>
        )}
        {(stage === 'archived' || stage === 'rejected') && (
          <button type="button" onClick={() => onStatus('new')} className={secondaryBtn}>
            {t('backToJobs')}
          </button>
        )}
        {(stage === 'new' || stage === 'saved') && (
          <button
            type="button"
            onClick={() => onStatus('archived')}
            className="ml-auto min-h-[42px] rounded-lg px-3 text-sm font-semibold text-muted hover:bg-subtle hover:text-ink ui-interactive"
          >
            {t('notInterested')}
          </button>
        )}
      </div>

      {letterOpen && (
        <section aria-label={t('coverLetter')} className="panel-enter flex flex-col gap-3 rounded-xl border border-line bg-bg/50 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className={sectionTitle}>{t('coverLetter')}</h2>
            <div className="flex gap-1">
              {coverLetter && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="min-h-[38px] rounded-md px-3 text-xs font-semibold hover:bg-subtle ui-interactive"
                >
                  {copied ? t('copied') : t('copy')}
                </button>
              )}
              <button
                type="button"
                onClick={() => setLetterOpen(false)}
                className="min-h-[38px] rounded-md px-3 text-xs font-semibold text-muted hover:bg-subtle hover:text-ink ui-interactive"
              >
                {t('hide')}
              </button>
            </div>
          </div>
          {generating && (
            <div role="status" aria-label={t('writingLetter')} className="space-y-2 py-1 animate-pulse">
              <div className="h-3.5 w-11/12 rounded bg-subtle" />
              <div className="h-3.5 w-full rounded bg-subtle" />
              <div className="h-3.5 w-2/3 rounded bg-subtle" />
            </div>
          )}
          {letterError && (
            <p className="text-sm">
              {letterError}{' '}
              <button
                type="button"
                onClick={() => {
                  setLetterError(null);
                  handleLetter();
                }}
                className="min-h-[40px] font-semibold underline underline-offset-[3px]"
              >
                {t('tryAgain')}
              </button>
            </p>
          )}
          {coverLetter && <Paragraphs text={coverLetter} className="max-w-[70ch] text-base leading-relaxed" />}
        </section>
      )}

      {job.ai_summary && (
        <div className="flex flex-col gap-2.5 border-t border-line pt-7">
          <h2 className={sectionTitle}>{t('summary')}</h2>
          <p className="max-w-[62ch] text-base leading-relaxed">{job.ai_summary}</p>
        </div>
      )}

      {(matched.length > 0 || missing.length > 0) && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(220px,100%),1fr))] gap-6">
          {matched.length > 0 && (
            <div className="flex flex-col gap-2.5">
              <h2 className={sectionTitle}>{t('youCover')}</h2>
              <ul className="flex flex-col gap-1.5">
                {matched.map((s) => (
                  <li key={s} className="flex items-center gap-2.5 font-medium">
                    <Check aria-hidden="true" strokeWidth={3} className="h-4 w-4 flex-none text-accent" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {missing.length > 0 && (
            <div className="flex flex-col gap-2.5">
              <h2 className={sectionTitle}>{t('youLack')}</h2>
              <ul className="flex flex-col gap-1.5">
                {missing.map((s) => (
                  <li key={s} className="flex items-center gap-2.5 text-muted">
                    <Minus aria-hidden="true" strokeWidth={3} className="h-4 w-4 flex-none" />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {job.description && (
        <div className="flex flex-col gap-4 border-t border-line pt-5">
          <button
            type="button"
            onClick={() => setShowDescription((v) => !v)}
            aria-expanded={showDescription}
            className="min-h-[44px] self-start font-semibold underline underline-offset-[3px]"
          >
            {showDescription ? t('hideDescription') : t('showDescription')}
          </button>
          {showDescription && <Paragraphs text={job.description} className="max-w-[70ch] leading-relaxed" />}
        </div>
      )}

      {onDelete && (
        <div className="border-t border-line pt-5">
          <button
            type="button"
            onClick={() => {
              if (window.confirm(t('confirmDelete'))) onDelete();
            }}
            className="min-h-[44px] rounded px-2 -ml-2 text-sm font-semibold text-muted hover:bg-subtle hover:text-ink"
          >
            {t('deleteJob')}
          </button>
        </div>
      )}
    </article>
  );
};

const Paragraphs: React.FC<{ text: string; className?: string }> = ({ text, className }) => (
  <div className={className}>
    {text.split('\n').map((line, i) => (
      <React.Fragment key={i}>
        {i > 0 && <br />}
        {line}
      </React.Fragment>
    ))}
  </div>
);
