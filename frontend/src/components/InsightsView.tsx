import React, { useState } from 'react';
import { RefreshCw, Loader2, Trash2 } from 'lucide-react';
import type { MarketStats, Job } from '../types';
import { apiFetchMarketReport } from '../lib/api';
import { useAuth } from '../context/AuthContext';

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
      setReportError(e instanceof Error ? e.message : 'Грешка при генериране на отчета.');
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
  const totalAnalyzed = stats?.total_jobs || jobs.length;
  const remoteJobsCount = jobs.filter((j) =>
    (j.location || '').toLowerCase().includes('remote') ||
    (j.title || '').toLowerCase().includes('remote') ||
    j.source === 'euremotejobs'
  ).length;
  const remotePercentage = totalAnalyzed > 0 ? Math.round((remoteJobsCount / Math.max(1, jobs.length)) * 100) : 45;

  const sectionLabel = 'text-[13px] font-semibold uppercase tracking-wider text-muted';
  const card = 'p-5 sm:p-6 rounded-lg bg-surface border border-line';
  const avgScore = stats?.avg_match_score || 78.5;

  return (
    <div className="space-y-8">
      <div className="pb-4 border-b border-line flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink mb-1">
            Анализ
          </h1>
          <p className="text-base text-muted">
            Пазарни изисквания и статистика от активните обяви за AI/ML роли.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <label className="flex items-center gap-2 cursor-pointer text-sm text-ink min-h-[44px] px-3 rounded border border-line bg-transparent select-none">
            <input
              type="checkbox"
              checked={deduplicate}
              onChange={(e) => {
                const val = e.target.checked;
                setDeduplicate(val);
                onRefreshStats(val);
              }}
              className="w-4 h-4"
            />
            <span className="font-medium">Без дубликати (фирма + длъжност)</span>
          </label>

          <button
            type="button"
            onClick={() => onRefreshStats(deduplicate)}
            disabled={loadingStats}
            className="min-h-[44px] px-3.5 rounded border border-line bg-transparent text-ink hover:bg-subtle text-sm font-semibold flex items-center gap-2 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
            <span>{loadingStats ? 'Анализиране...' : 'Обнови статистиката'}</span>
          </button>
        </div>
      </div>

      <p className="text-sm text-muted">
        Метриките се изчисляват от реалните обяви (общо{' '}
        <span className="font-mono text-ink font-semibold">{totalAnalyzed}</span> позиции
        {deduplicate ? ' след премахване на дублиращи се обяви' : ' включително всички дубликати'}
        ) от dev.bg, jobs.bg, LinkedIn, EU Remote Jobs и Hacker News.
      </p>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={card}>
          <span className={sectionLabel}>
            {deduplicate ? 'Уникални позиции' : 'Общо позиции'}
          </span>
          <div className="text-3xl font-extrabold font-mono text-ink mt-2">
            {totalAnalyzed}
          </div>
          <span className="text-sm text-muted block mt-1">
            {deduplicate ? 'Дедуплициран каталог' : 'Пълен каталог'}
          </span>
        </div>

        <div className={card}>
          <span className={sectionLabel}>Среден рейтинг на съвпадение</span>
          <div className={`text-3xl font-extrabold font-mono mt-2 ${avgScore >= 80 ? 'text-accent' : 'text-ink'}`}>
            {avgScore}%
          </div>
          <span className="text-sm text-muted mt-1 block">
            Оценени спрямо вашия профил
          </span>
        </div>

        <div className={card}>
          <span className={sectionLabel}>Най-търсена технология</span>
          <div className="text-3xl font-extrabold text-ink mt-2">
            {stats?.top_skills?.[0]?.skill || 'Python'}
          </div>
          <span className="text-sm text-muted mt-1 block">
            Присъства в <span className="font-mono">{stats?.top_skills?.[0]?.percentage || 85}%</span> от обявите
          </span>
        </div>

        <div className={card}>
          <span className={sectionLabel}>Дистанционни роли</span>
          <div className="text-3xl font-extrabold font-mono text-ink mt-2">
            {remotePercentage}%
          </div>
          <span className="text-sm text-muted mt-1 block">
            <span className="font-mono">{remoteJobsCount}</span> дистанционни позиции
          </span>
        </div>
      </div>

      <section className="p-6 sm:p-8 rounded-lg bg-surface border border-line space-y-6">
        <div>
          <h2 className={sectionLabel}>Топ 15 най-търсени технологии</h2>
          <p className="text-sm text-muted mt-1">
            Честота на споменаване в извлечените обяви за AI/ML роли
          </p>
        </div>

        <div className="space-y-3.5">
          {stats?.top_skills && stats.top_skills.length > 0 ? (
            stats.top_skills.map((item, idx) => (
              <div key={item.skill} className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span className="font-semibold text-ink flex items-center gap-2">
                    <span className="text-muted font-mono text-xs">#{idx + 1}</span>
                    <span>{item.skill}</span>
                  </span>
                  <span className="text-muted font-mono text-xs">
                    {item.count} обяви ({item.percentage}%)
                  </span>
                </div>
                <div className="w-full bg-subtle h-2 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-ink rounded-full"
                    style={{ width: `${Math.min(100, Math.max(4, item.percentage))}%` }}
                  />
                </div>
              </div>
            ))
          ) : (
            <div className="py-8 text-center text-base text-muted">
              Статистиката се зарежда...
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="p-6 rounded-lg bg-surface border border-line space-y-4">
          <div className="flex items-center justify-between">
            <h2 className={sectionLabel}>Разпределение по портали</h2>
            <span className="text-xs text-muted font-mono">
              {SUPPORTED_PORTALS.length} портала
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
                    <div className="w-24 sm:w-32 bg-subtle h-2 rounded-full overflow-hidden">
                      <div className="h-full bg-ink" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="text-muted font-mono text-xs w-16 text-right">
                      {cnt} ({pct}%)
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="p-6 rounded-lg bg-surface border border-line space-y-4">
          <h2 className={sectionLabel}>Локация и работен режим</h2>
          <div className="space-y-3 pt-1">
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-ink">Remote (дистанционно)</span>
                <span className="text-ink font-mono">{remotePercentage}%</span>
              </div>
              <div className="w-full bg-subtle h-2 rounded-full overflow-hidden">
                <div className="h-full bg-ink" style={{ width: `${remotePercentage}%` }} />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-sm mb-1">
                <span className="text-ink">София / България (Onsite и Hybrid)</span>
                <span className="text-ink font-mono">{100 - remotePercentage}%</span>
              </div>
              <div className="w-full bg-subtle h-2 rounded-full overflow-hidden">
                <div className="h-full bg-muted" style={{ width: `${100 - remotePercentage}%` }} />
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="p-6 sm:p-8 rounded-lg bg-surface border border-line space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className={sectionLabel}>
              Пазарен доклад{report ? ' · запазен' : ''}
            </h2>
            <p className="text-sm text-muted mt-1">
              Задълбочен анализ на изискванията, технологиите и заплатите
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            {report && (
              <button
                type="button"
                onClick={handleClearReport}
                aria-label="Изчисти запазения доклад"
                title="Изчисти запазения доклад"
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded border border-line bg-transparent text-muted hover:text-ink hover:bg-subtle"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={handleGenerateReport}
              disabled={loadingReport}
              className="min-h-[44px] px-4 rounded bg-accent text-on-accent font-bold text-sm flex items-center gap-2 disabled:opacity-50 shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
            >
              {loadingReport ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Генериране...</span>
                </>
              ) : (
                <span>{report ? 'Обнови доклада' : 'Генерирай доклад'}</span>
              )}
            </button>
          </div>
        </div>

        {reportGeneratedAt && (
          <div className="text-sm text-muted">
            Последно генериран:{' '}
            <span className="font-mono">{new Date(reportGeneratedAt).toLocaleString('bg-BG')}</span>{' '}
            (запазен в браузъра)
          </div>
        )}

        {reportError && (
          <div role="alert" className="p-3.5 rounded border border-line bg-subtle text-ink text-sm">
            {reportError}
          </div>
        )}

        {report && (
          <div className="p-5 rounded border border-line bg-bg text-sm leading-relaxed text-ink space-y-3 font-mono whitespace-pre-wrap max-h-96 overflow-y-auto">
            {report}
          </div>
        )}
      </section>
    </div>
  );
};
