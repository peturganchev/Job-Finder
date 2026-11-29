import { useEffect, useMemo, useRef, useState } from 'react';
import type { ApplicationStatus, Job } from '../types';

interface ApplicationsViewProps {
  jobs: Job[];
  onStatusChange: (jobId: string | number, status: ApplicationStatus) => void;
  onOpenJob: (job: Job) => void;
}

type ActiveStage = 'offer' | 'interview' | 'applied' | 'saved';

const STAGE_LABEL: Partial<Record<ApplicationStatus, string>> = {
  saved: 'Запазени',
  applied: 'Кандидатствал',
  interview: 'Интервю',
  offer: 'Оферта',
  rejected: 'Отказали',
  archived: 'Архивирана',
};

const SECTIONS: ActiveStage[] = ['offer', 'interview', 'applied', 'saved'];

const SUMMARY: { status: ActiveStage; title: string; hint: string }[] = [
  { status: 'saved', title: '1 · Запазени', hint: 'още не си кандидатствал' },
  { status: 'applied', title: '2 · Кандидатствал', hint: 'чакаш отговор' },
  { status: 'interview', title: '3 · Интервю', hint: 'предстои разговор' },
  { status: 'offer', title: '4 · Оферта', hint: 'чака твоето решение' },
];

const MOVE_ITEMS: { status: ApplicationStatus; label: string; muted?: boolean }[] = [
  { status: 'saved', label: 'Запазени' },
  { status: 'applied', label: 'Кандидатствал' },
  { status: 'interview', label: 'Интервю' },
  { status: 'offer', label: 'Оферта' },
  { status: 'rejected', label: 'Отказаха ми', muted: true },
  { status: 'archived', label: 'Отказах се · архивирай', muted: true },
  { status: 'new', label: 'Върни в „Обяви“', muted: true },
];

function daysSince(job: Job): number | null {
  const raw = job.updated_at ?? job.scraped_at;
  if (!raw) return null;
  const t = new Date(raw).getTime();
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((Date.now() - t) / 86400000));
}

function ago(days: number): string {
  if (days === 0) return 'днес';
  if (days === 1) return 'вчера';
  return `преди ${days} дни`;
}

function contextLine(job: Job): string {
  const d = daysSince(job);
  switch (job.status) {
    case 'applied':
      if (d === null) return 'Кандидатствал';
      return d >= 7 ? `Без отговор от ${d} дни` : `Кандидатствал ${ago(d)}`;
    case 'interview':
      return d === null ? 'Интервю' : `Интервю · обновено ${ago(d)}`;
    case 'offer':
      return d === null ? 'Оферта' : `Оферта · обновено ${ago(d)}`;
    case 'saved':
      return d === null ? 'Запазена' : `Запазена ${ago(d)}`;
    case 'rejected':
      return d === null ? 'Отказ' : `Отказ · ${ago(d)}`;
    case 'archived':
      return d === null ? 'Архивирана' : `Архивирана ${ago(d)}`;
    default:
      return '';
  }
}

function scoreClass(score: number | null | undefined): string {
  if (score == null) return 'text-muted';
  if (score >= 80) return 'text-accent';
  if (score >= 60) return 'text-ink';
  return 'text-muted';
}

interface RowProps {
  job: Job;
  first: boolean;
  open: boolean;
  onToggle: (id: string | number | null) => void;
  onStatusChange: ApplicationsViewProps['onStatusChange'];
  onOpenJob: ApplicationsViewProps['onOpenJob'];
}

function Row({ job, first, open, onToggle, onStatusChange, onOpenJob }: RowProps) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const items = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    const current = menuRef.current?.querySelector<HTMLButtonElement>('[aria-current="true"]');
    (current ?? items?.[0])?.focus();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !triggerRef.current?.contains(t)) onToggle(null);
    };
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Node;
      if (!menuRef.current?.contains(t) && !triggerRef.current?.contains(t)) onToggle(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('focusin', onFocus);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('focusin', onFocus);
    };
  }, [open, onToggle]);

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onToggle(null);
      triggerRef.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? [],
    );
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  const pick = (status: ApplicationStatus) => {
    onToggle(null);
    triggerRef.current?.focus();
    if (status !== job.status) onStatusChange(job.id, status);
  };

  return (
    <div
      className={`relative flex flex-wrap items-center gap-x-6 gap-y-2 py-3.5 pl-5 pr-4 ${
        first ? '' : 'border-t border-line'
      }`}
    >
      <div className="flex min-w-0 flex-[1.2_1_260px] flex-col gap-0.5">
        <button
          type="button"
          onClick={() => onOpenJob(job)}
          className="min-h-[44px] truncate bg-transparent p-0 text-left font-sans text-[17px] font-bold tracking-tight text-ink hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
        >
          {job.title}
        </button>
        <span className="truncate text-sm text-muted">
          {[job.company, job.location].filter(Boolean).join(' · ')}
        </span>
      </div>
      <div
        className={`min-w-0 flex-[1_1_220px] text-[15px] ${
          job.status === 'offer' || job.status === 'interview' ? 'font-semibold text-ink' : 'text-muted'
        }`}
      >
        {contextLine(job)}
      </div>
      <div
        className={`w-9 flex-none text-right font-mono text-[15px] font-medium ${scoreClass(job.match_score)}`}
        title="Съвпадение с профила"
      >
        {job.match_score != null ? Math.round(job.match_score) : '—'}
      </div>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => onToggle(open ? null : job.id)}
        className={`flex min-h-[44px] w-[172px] flex-none items-center justify-between gap-2 rounded border bg-transparent px-3.5 font-sans text-[15px] font-semibold text-ink hover:bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink ${
          open ? 'border-ink' : 'border-line'
        }`}
      >
        {STAGE_LABEL[job.status] ?? job.status}
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          aria-label="Премести в етап"
          onKeyDown={onMenuKey}
          className="absolute right-4 top-[calc(100%-8px)] z-10 flex w-60 flex-col rounded-lg border border-line bg-surface p-1.5"
        >
          <div className="px-2.5 pb-1.5 pt-2 text-xs font-bold uppercase tracking-wider text-muted">
            Премести в
          </div>
          {MOVE_ITEMS.map((item, i) => {
            const current = item.status === job.status;
            return (
              <div key={item.status}>
                {i === 4 && <div aria-hidden="true" className="mx-1 my-1.5 h-px bg-line" />}
                <button
                  type="button"
                  role="menuitem"
                  aria-current={current ? 'true' : undefined}
                  onClick={() => pick(item.status)}
                  className={`flex min-h-[44px] w-full items-center justify-between rounded px-2.5 text-left font-sans text-[15px] hover:bg-subtle focus-visible:bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink ${
                    current ? 'bg-subtle font-bold text-ink' : item.muted ? 'text-muted' : 'text-ink'
                  }`}
                >
                  {item.label}
                  {current && (
                    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M5 12.5l4.5 4.5L19 7.5" />
                    </svg>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ApplicationsView({ jobs, onStatusChange, onOpenJob }: ApplicationsViewProps) {
  const [openId, setOpenId] = useState<string | number | null>(null);

  const byStatus = useMemo(() => {
    const map: Record<string, Job[]> = {};
    for (const j of jobs) (map[j.status] ??= []).push(j);
    return map;
  }, [jobs]);

  const closed = [...(byStatus.rejected ?? []), ...(byStatus.archived ?? [])];
  const total = SECTIONS.reduce((n, s) => n + (byStatus[s]?.length ?? 0), 0);

  const renderRows = (list: Job[]) =>
    list.map((job, i) => (
      <Row
        key={job.id}
        job={job}
        first={i === 0}
        open={openId === job.id}
        onToggle={setOpenId}
        onStatusChange={onStatusChange}
        onOpenJob={onOpenJob}
      />
    ));

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-7 px-4 py-8 font-sans text-ink sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h1 className="text-[34px] font-extrabold leading-tight tracking-tight">Кандидатури</h1>
        <p className="text-[15px] text-muted">
          Само обявите, по които си предприел нещо. Новите стоят в „Обяви“.
        </p>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-px overflow-hidden rounded-lg border border-line bg-line">
        {SUMMARY.map((s) => (
          <div key={s.status} className="flex flex-col gap-1 bg-surface px-5 py-4">
            <div className="text-sm font-semibold text-muted">{s.title}</div>
            <div
              className={`font-mono text-4xl font-semibold leading-tight ${
                s.status === 'offer' ? 'text-accent' : 'text-ink'
              }`}
            >
              {byStatus[s.status]?.length ?? 0}
            </div>
            <div className="text-sm text-muted">{s.hint}</div>
          </div>
        ))}
      </div>

      {total === 0 && (
        <p className="rounded-lg border border-line bg-surface px-5 py-4 text-[15px] text-muted">
          Още нямаш кандидатури. Запази или отбележи обява от „Обяви“.
        </p>
      )}

      {SECTIONS.map((s) => {
        const list = byStatus[s] ?? [];
        if (list.length === 0) return null;
        return (
          <section key={s} className="flex flex-col gap-2.5">
            <h2 className="flex items-baseline gap-2.5 text-[13px] font-bold uppercase tracking-wider text-muted">
              <span className="text-ink">{STAGE_LABEL[s]}</span>
              <span className="font-mono font-medium">{list.length}</span>
            </h2>
            <div className="rounded-lg border border-line bg-surface">{renderRows(list)}</div>
          </section>
        );
      })}

      {closed.length > 0 && (
        <details className="group flex flex-col gap-2.5">
          <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 rounded-lg border border-line px-5 hover:bg-subtle focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink [&::-webkit-details-marker]:hidden">
            <span className="font-bold">Приключени ({closed.length})</span>
            <svg aria-hidden="true" className="flex-none text-muted transition-transform group-open:rotate-90" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </summary>
          <div className="mt-2.5 rounded-lg border border-line bg-surface">{renderRows(closed)}</div>
        </details>
      )}
    </div>
  );
}
