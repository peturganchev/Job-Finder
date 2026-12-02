import React, { useState } from 'react';
import { RefreshCw, Loader2, Trash2 } from 'lucide-react';
import type { MarketStats, Job } from '../types';
import { apiFetchMarketReport } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { localeOf, useLang, useT } from '../i18n';
import { insightsStrings } from '../i18n/strings/insights';

interface InsightsViewProps {
  stats: MarketStats | null;
  jobs: Job[];
  loadingStats: boolean;
  onRefreshStats: (deduplicate?: boolean) => void;
}

const REPORT_STORAGE_PREFIX = 'jobfinder_v2_ai_market_report';

/** Active scraping portals */
const SUPPORTED_PORTALS = [
  { id: 'dev.bg', name: 'dev.bg' },
  { id: 'jobs.bg', name: 'jobs.bg' },
  { id: 'linkedin', name: 'LinkedIn' },
  { id: 'euremotejobs', name: 'EU Remote Jobs' },
  { id: 'hackernews', name: 'Hacker News' },
  { id: 'himalayas', name: 'Himalayas' },
  { id: 'remoteok', name: 'Remote OK' },
  { id: 'weworkremotely', name: 'We Work Remotely' },
];

export const InsightsView: React.FC<InsightsViewProps> = ({
  stats,
  jobs,
  loadingStats,
  onRefreshStats,
}) => {
  const { session } = useAuth();
  const t = useT(insightsStrings);
  const { lang } = useLang();
  // Render a translated string with one value in a styled span ({v} marks its position)
  const withValue = (key: Parameters<typeof t>[0], value: React.ReactNode, cls: string, vars?: Record<string, string | number>) => {
    const [before, after = ''] = t(key, { ...vars, v: '{v}' }).split('{v}');
    return (
      <>
        {before}
        <span className={cls}>{value}</span>
        {after}
      </>
    );
  };
  const uid = session?.user?.id ?? 'anon';
  const REPORT_STORAGE_KEY = `${REPORT_STORAGE_PREFIX}:${uid}`;
  const REPORT_TIME_KEY = `${REPORT_STORAGE_PREFIX}_time:${uid}`;

  // Deduplication toggle (default true to eliminate cross-portal duplicates)
  const [deduplicate, setDeduplicate] = useState<boolean>(true);

  // Persistent market report state across browser tabs & refreshes
  const [report, setReport] = useState<string | null>(() => {
    try {
      return localStorage.getItem(REPORT_STORAGE_KEY) || null;
    } catch {
      return null;
    }
  });

  const [reportGeneratedAt, setReportGeneratedAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem(REPORT_TIME_KEY) || null;
    } catch {
      return null;
    }
  });

  const [loadingReport, setLoadingReport] = useState<boolean>(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const handleGenerateReport = async () => {
    setLoadingReport(true);
    setReportError(null);
    try {
      const res = await apiFetchMarketReport(40, session?.access_token);
      setReport(res.report);
      setReportGeneratedAt(res.generated_at);
      try {
        localStorage.setItem(REPORT_STORAGE_KEY, res.report);
        localStorage.setItem(REPORT_TIME_KEY, res.generated_at);
      } catch {
        // ignore
      }
    } catch (e: unknown) {
      setReportError(e instanceof Error ? e.message : t('reportError'));
    } finally {
      setLoadingReport(false);
    }
  };

  const handleClearReport = () => {
    setReport(null);
    setReportGeneratedAt(null);
    try {
      localStorage.removeItem(REPORT_STORAGE_KEY);
      localStorage.removeItem(REPORT_TIME_KEY);
    } catch {
      // ignore
    }
  };

  // Compute portal counts across all 5 supported portals + any detected sources
  const portalCounts: Record<string, number> = {};
  SUPPORTED_PORTALS.forEach((p) => {
    portalCounts[p.id] = 0;
  });

  // Count from current jobs or backend stats.by_source
  if (stats?.by_source && Object.keys(stats.by_source).length > 0) {
    Object.entries(stats.by_source).forEach(([src, cnt]) => {
      const s = src.toLowerCase().trim();
      portalCounts[s] = (portalCounts[s] || 0) + cnt;
    });
  } else {
    jobs.forEach((j) => {
      const src = (j.source || 'other').toLowerCase().trim();
      portalCounts[src] = (portalCounts[src] || 0) + 1;
    });
  }

  // Distribution by remote vs onsite
  const totalAnalyzed = stats?.total_jobs ?? jobs.length;
  const remoteJobsCount = jobs.filter((j) =>
    (j.location || '').toLowerCase().includes('remote') ||
    (j.title || '').toLowerCase().includes('remote') ||
    j.source === 'euremotejobs'
  ).length;
  const remotePercentage = jobs.length > 0 ? Math.round((remoteJobsCount / jobs.length) * 100) : null;

  const sectionLabel = 'section-kicker';
  const avgScore = typeof stats?.avg_match_score === 'number' ? stats.avg_match_score : null;
  const topSkill = stats?.top_skills?.[0] ?? null;
  const statsPending = loadingStats && !stats;

  return (
    <div className="space-y-8">
      <div className="pb-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-ink mb-1">
            {t('title')}
          </h1>
          <p className="text-sm text-muted">
            {t('subtitle')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <label className="flex items-center gap-2 cursor-pointer text-sm text-ink min-h-[42px] px-3 rounded-lg border border-line bg-surface hover:bg-subtle select-none ui-interactive">
            <input
              type="checkbox"
              checked={deduplicate}
              onChange={(e) => {
                const val = e.target.checked;
                setDeduplicate(val);
                onRefreshStats(val);
              }}
              className="w-4 h-4 accent-accent"
            />
            <span className="font-medium">{t('dedupe')}</span>
          </label>

          <button
            type="button"
            onClick={() => onRefreshStats(deduplicate)}
            disabled={loadingStats}
            className="min-h-[42px] px-3.5 rounded-lg border border-line bg-surface text-ink hover:bg-subtle text-sm font-semibold flex items-center gap-2 disabled:opacity-50 ui-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
            <span>{loadingStats ? t('analysing') : t('refresh')}</span>
          </button>
        </div>
      </div>

      <p className="text-sm text-muted">
        {withValue(deduplicate ? 'metricsDedup' : 'metricsAll', totalAnalyzed, 'font-mono tabular-nums text-ink font-semibold', { n: '{v}' })}
      </p>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-px overflow-hidden rounded-xl border border-line bg-line">
        <div className="flex flex-col gap-1 bg-surface px-5 py-4">
          <span className={sectionLabel}>
            {deduplicate ? t('uniquePositions') : t('totalPositions')}
          </span>
          {statsPending ? (
            <div className="h-9 w-20 rounded bg-subtle animate-pulse mt-1" />
          ) : (
            <div className="text-3xl font-semibold font-mono tabular-nums text-ink mt-1">
              {totalAnalyzed}
            </div>
          )}
          <span className="text-sm text-muted">
            {deduplicate ? t('dedupCatalog') : t('fullCatalog')}
          </span>
        </div>

        <div className="flex flex-col gap-1 bg-surface px-5 py-4">
          <span className={sectionLabel}>{t('avgMatch')}</span>
          {statsPending ? (
            <div className="h-9 w-24 rounded bg-subtle animate-pulse mt-1" />
          ) : (
            <div className={`text-3xl font-semibold font-mono tabular-nums mt-1 ${avgScore != null && avgScore >= 80 ? 'text-accent' : 'text-ink'}`}>
              {avgScore != null ? `${avgScore}%` : '—'}
            </div>
          )}
          <span className="text-sm text-muted">
            {t('scoredAgainst')}
          </span>
        </div>

        <div className="flex flex-col gap-1 bg-surface px-5 py-4">
          <span className={sectionLabel}>{t('topTech')}</span>
          {statsPending ? (
            <div className="h-9 w-28 rounded bg-subtle animate-pulse mt-1" />
          ) : (
            <div className="text-3xl font-semibold text-ink mt-1 truncate">
              {topSkill ? topSkill.skill : '—'}
            </div>
          )}
          <span className="text-sm text-muted">
            {topSkill ? withValue('presentIn', `${topSkill.percentage}%`, 'font-mono tabular-nums', { p: '{v}' }) : '—'}
          </span>
        </div>

        <div className="flex flex-col gap-1 bg-surface px-5 py-4">
          <span className={sectionLabel}>{t('remoteRoles')}</span>
          {statsPending ? (
            <div className="h-9 w-20 rounded bg-subtle animate-pulse mt-1" />
          ) : (
            <div className="text-3xl font-semibold font-mono tabular-nums text-ink mt-1">
              {remotePercentage != null ? `${remotePercentage}%` : '—'}
            </div>
          )}
          <span className="text-sm text-muted">
            {withValue('remotePositions', remoteJobsCount, 'font-mono tabular-nums', { n: '{v}' })}
          </span>
        </div>
      </div>

      <section className="p-6 sm:p-8 rounded-xl bg-surface border border-line space-y-6">
        <div>
          <h2 className={sectionLabel}>{t('top15')}</h2>
          <p className="text-sm text-muted mt-1">
            {t('top15Body')}
          </p>
        </div>

        <div className="space-y-3.5">
          {stats?.top_skills && stats.top_skills.length > 0 ? (
            stats.top_skills.map((item, idx) => (
              <div key={item.skill} className="space-y-1.5">
                <div className="flex justify-between text-sm">
                  <span className="font-semibold text-ink flex items-center gap-2">
                    <span className="text-muted font-mono tabular-nums text-xs w-6">#{idx + 1}</span>
                    <span>{item.skill}</span>
                  </span>
                  <span className="text-muted font-mono tabular-nums text-xs">
                    {t('listings', { n: item.count, p: item.percentage })}
                  </span>
                </div>
                <div className="w-full bg-subtle h-1.5 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-[width] duration-500 ease-weighted ${idx === 0 ? 'bg-accent' : 'bg-ink'}`}
                    style={{ width: `${Math.min(100, Math.max(4, item.percentage))}%` }}
                  />
                </div>
              </div>
            ))
          ) : loadingStats ? (
            <div role="status" aria-label={t('statsLoading')} className="space-y-3.5 py-2 animate-pulse">
              {[76, 62, 54, 44, 38].map((w) => (
                <div key={w} className="space-y-2">
                  <div className="flex justify-between">
                    <div className="h-3.5 w-28 rounded bg-subtle" />
                    <div className="h-3.5 w-16 rounded bg-subtle" />
                  </div>
                  <div className="h-1.5 rounded-full bg-subtle" style={{ width: `${w}%` }} />
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-sm text-muted">
              {t('statsLoading')}
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="p-6 rounded-xl bg-surface border border-line space-y-4">
          <div className="flex items-center justify-between">
            <h2 className={sectionLabel}>{t('byPortal')}</h2>
            <span className="text-xs text-muted font-mono tabular-nums">
              {t('portals', { n: SUPPORTED_PORTALS.length })}
            </span>
          </div>

          <div className="space-y-3 pt-1">
            {SUPPORTED_PORTALS.map((portal) => {
              const cnt = portalCounts[portal.id] || 0;
              const pct = totalAnalyzed > 0 ? Math.round((cnt / totalAnalyzed) * 100) : 0;
              return (
                <div key={portal.id} className="flex items-center justify-between text-sm">
                  <span className="text-ink font-medium min-w-[120px]">{portal.name}</span>
                  <div className="flex items-center gap-3 flex-1 justify-end">
                    <div className="w-24 sm:w-32 bg-subtle h-1.5 rounded-full overflow-hidden">
                      <div className="h-full bg-ink rounded-full transition-[width] duration-500 ease-weighted" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-muted font-mono tabular-nums text-xs w-16 text-right">
                      {cnt} ({pct}%)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="p-6 rounded-xl bg-surface border border-line space-y-4">
          <h2 className={sectionLabel}>{t('locationMode')}</h2>
          <div className="space-y-3 pt-1">
            <div>
              <div className="flex justify-between text-sm mb-1.5">
                <span className="text-ink">{t('remote')}</span>
                <span className="text-ink font-mono tabular-nums">{remotePercentage != null ? `${remotePercentage}%` : '—'}</span>
              </div>
              <div className="w-full bg-subtle h-1.5 rounded-full overflow-hidden">
                <div className="h-full bg-accent rounded-full transition-[width] duration-500 ease-weighted" style={{ width: `${remotePercentage ?? 0}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-sm mb-1.5">
                <span className="text-ink">{t('onsite')}</span>
                <span className="text-ink font-mono tabular-nums">{remotePercentage != null ? `${100 - remotePercentage}%` : '—'}</span>
              </div>
              <div className="w-full bg-subtle h-1.5 rounded-full overflow-hidden">
                <div className="h-full bg-muted rounded-full transition-[width] duration-500 ease-weighted" style={{ width: `${remotePercentage != null ? 100 - remotePercentage : 0}%` }} />
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="p-6 sm:p-8 rounded-xl bg-surface border border-line space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className={sectionLabel}>
              {report ? t('marketReportSaved') : t('marketReport')}
            </h2>
            <p className="text-sm text-muted mt-1">
              {t('reportBody')}
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            {report && (
              <button
                type="button"
                onClick={handleClearReport}
                aria-label={t('clearReport')}
                title={t('clearReport')}
                className="min-h-[42px] min-w-[42px] inline-flex items-center justify-center rounded-lg border border-line bg-transparent text-muted hover:text-ink hover:bg-subtle ui-interactive"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={handleGenerateReport}
              disabled={loadingReport}
              className="min-h-[42px] px-4 rounded-lg bg-accent text-on-accent font-semibold text-sm flex items-center gap-2 hover:opacity-90 disabled:opacity-50 shrink-0 ui-interactive focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              {loadingReport ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t('generating')}</span>
                </>
              ) : (
                <span>{report ? t('updateReport') : t('generateReport')}</span>
              )}
            </button>
          </div>
        </div>

        {reportGeneratedAt && (
          <div className="text-xs text-muted">
            {withValue('lastGenerated', new Date(reportGeneratedAt).toLocaleString(localeOf(lang)), 'font-mono tabular-nums', { date: '{v}' })}
          </div>
        )}

        {reportError && (
          <div role="alert" className="p-3.5 rounded-lg border border-line bg-subtle text-ink text-sm">
            {reportError}
          </div>
        )}

        {report && (
          <div className="panel-enter p-5 sm:p-6 rounded-xl border border-line bg-bg/60 text-sm leading-relaxed text-ink whitespace-pre-wrap max-h-96 overflow-y-auto">
            <div className="max-w-[72ch]">{report}</div>
          </div>
        )}
      </section>
    </div>
  );
};
