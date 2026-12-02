import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Minus } from 'lucide-react';
import { useT } from '../i18n';
import { shellStrings } from '../i18n/strings/shell';

interface LandingViewProps {
  onOpenAuth: () => void;
  onOpenWaitlist: () => void;
  onOpenPrivacy: () => void;
}

const PORTALS = [
  'dev.bg',
  'jobs.bg',
  'LinkedIn',
  'EU Remote Jobs',
  'Hacker News',
  'Himalayas',
  'Remote OK',
  'We Work Remotely',
];

interface SampleJob {
  id: string;
  score: number;
  title: string;
  company: string;
  location: string;
  salary: string;
  source: string;
  matched: string[];
  missing: string[];
}

const SAMPLE_JOBS: SampleJob[] = [
  {
    id: 'ai',
    score: 92,
    title: 'Senior AI Systems Engineer',
    company: 'Kestrel Labs',
    location: 'Remote EU',
    salary: '€5 400 – €6 800',
    source: 'EU Remote Jobs',
    matched: ['Python', 'FastAPI', 'LLM Evals', 'PostgreSQL'],
    missing: ['Rust'],
  },
  {
    id: 'ml',
    score: 84,
    title: 'Applied ML Engineer',
    company: 'Vitosha Data',
    location: 'Sofia · Hybrid',
    salary: '7 500 – 9 200 BGN',
    source: 'dev.bg',
    matched: ['Python', 'PyTorch', 'RAG', 'Docker'],
    missing: ['Kubernetes'],
  },
  {
    id: 'be',
    score: 76,
    title: 'Python Backend Engineer',
    company: 'Nordic Telemetry',
    location: 'Remote',
    salary: '€4 600 – €5 500',
    source: 'Himalayas',
    matched: ['Python', 'FastAPI', 'SQL', 'AsyncIO'],
    missing: ['Kafka', 'Go'],
  },
];

const TaglineReveal: React.FC<{ text: string }> = ({ text }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [revealed, setRevealed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (revealed) return;
    const node = ref.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setRevealed(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.35 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [revealed]);

  const words = text.split(' ');

  return (
    <section className="border-t border-line py-16 sm:py-24">
      <div ref={ref} className="max-w-[680px]">
        <p className="text-3xl sm:text-4xl font-semibold tracking-tight leading-tight">
          {words.map((word, index) => (
            <span
              key={`${word}-${index}`}
              className={`inline-block mr-[0.28em] transition-colors duration-500 ease-weighted ${
                revealed ? 'text-ink' : 'text-ink/25'
              }`}
              style={revealed ? { transitionDelay: `${Math.min(index * 45, 720)}ms` } : undefined}
            >
              {word}
            </span>
          ))}
        </p>
      </div>
    </section>
  );
};

export const LandingView: React.FC<LandingViewProps> = ({
  onOpenAuth,
  onOpenWaitlist,
  onOpenPrivacy,
}) => {
  const t = useT(shellStrings);
  const [activeId, setActiveId] = useState<string>(SAMPLE_JOBS[0].id);
  const activeJob = SAMPLE_JOBS.find((j) => j.id === activeId) ?? SAMPLE_JOBS[0];

  const steps = [
    { num: '01', title: t('step1Title'), body: t('step1Body') },
    { num: '02', title: t('step2Title'), body: t('step2Body') },
    { num: '03', title: t('step3Title'), body: t('step3Body') },
  ];

  return (
    <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
      <section className="grid grid-cols-1 lg:grid-cols-12 items-start gap-10 lg:gap-12 py-12 sm:py-20">
        <div className="lg:col-span-6 flex flex-col gap-6 max-w-[680px]">
          <p className="section-kicker">{t('heroKicker')}</p>
          <h1 className="text-4xl sm:text-5xl font-bold tracking-tight leading-[1.08] text-ink">
            {t('heroTitle')}
          </h1>
          <p className="text-base sm:text-lg text-muted max-w-[52ch] leading-relaxed">
            {t('heroBody')}
          </p>
          <div className="flex flex-wrap items-center gap-4 pt-1">
            <button
              type="button"
              onClick={onOpenWaitlist}
              className="min-h-[48px] px-5 rounded-lg bg-accent text-on-accent text-base font-semibold inline-flex items-center gap-2 hover:opacity-90 ui-interactive"
            >
              <span>{t('requestAccess')}</span>
              <ArrowRight aria-hidden="true" className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenAuth}
              className="min-h-[44px] px-2 text-sm font-semibold text-ink underline underline-offset-4 hover:text-muted ui-interactive"
            >
              {t('alreadyInvited')} {t('signIn')}
            </button>
          </div>
          <p className="text-sm text-muted">
            {t('inviteOnly')}
          </p>
        </div>

        <aside
          aria-label={t('previewLabel')}
          className="lg:col-span-6 w-full rounded-xl border border-line bg-surface overflow-hidden"
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
            <span className="section-kicker">{t('previewLabel')}</span>
            <span className="text-xs text-muted">{t('previewSampleNote')}</span>
          </div>

          <div className="divide-y divide-line">
            {SAMPLE_JOBS.map((item) => {
              const selected = item.id === activeJob.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setActiveId(item.id)}
                  className={`flex w-full items-center gap-4 px-4 py-3 text-left transition-colors duration-200 ease-weighted ${
                    selected ? 'bg-subtle ring-1 ring-inset ring-ink/15' : 'hover:bg-subtle/70'
                  }`}
                >
                  <span className="flex w-10 flex-none flex-col gap-1.5">
                    <span
                      className={`font-mono text-lg font-bold tabular-nums leading-none ${
                        item.score >= 80 ? 'text-accent' : 'text-ink'
                      }`}
                    >
                      {item.score}
                    </span>
                    <span aria-hidden="true" className="block h-[3px] rounded-full bg-line">
                      <span
                        className={`block h-[3px] rounded-full ${item.score >= 80 ? 'bg-accent' : 'bg-ink'}`}
                        style={{ width: `${item.score}%` }}
                      />
                    </span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-center gap-2 min-w-0">
                      {selected && <span aria-hidden="true" className="h-1.5 w-1.5 flex-none rounded-full bg-accent" />}
                      <span className="truncate text-sm font-semibold text-ink">{item.title}</span>
                    </span>
                    <span className="truncate text-xs text-muted">
                      {item.company} · {item.location}
                    </span>
                  </span>
                  <span className="hidden sm:flex flex-none flex-col items-end gap-0.5 text-right">
                    <span className="font-mono text-xs tabular-nums text-ink">{item.salary}</span>
                    <span className="text-xs text-muted">{item.source}</span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="border-t border-line bg-bg/60 p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs text-muted">{activeJob.source} · {activeJob.location}</div>
                <div className="text-base font-bold text-ink truncate mt-0.5">{activeJob.title}</div>
                <div className="font-mono text-xs tabular-nums text-muted mt-0.5">{activeJob.salary}</div>
              </div>
              <div className="flex flex-col items-end flex-none">
                <span
                  className={`font-mono text-3xl font-semibold tabular-nums leading-none ${
                    activeJob.score >= 80 ? 'text-accent' : 'text-ink'
                  }`}
                >
                  {activeJob.score}
                </span>
                <span className="text-xs text-muted mt-1">{t('previewMatch')}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-line">
              <div className="space-y-1.5">
                <div className="section-kicker">{t('previewMatched')}</div>
                <ul className="space-y-1 text-sm text-ink">
                  {activeJob.matched.map((skill) => (
                    <li key={skill} className="flex items-center gap-2">
                      <Check aria-hidden="true" className="h-3.5 w-3.5 flex-none text-accent" strokeWidth={2.5} />
                      <span>{skill}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="space-y-1.5">
                <div className="section-kicker">{t('previewMissing')}</div>
                <ul className="space-y-1 text-sm text-muted">
                  {activeJob.missing.map((skill) => (
                    <li key={skill} className="flex items-center gap-2">
                      <Minus aria-hidden="true" className="h-3.5 w-3.5 flex-none" strokeWidth={2.5} />
                      <span>{skill}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </aside>
      </section>

      <section aria-label={t('portalsLabel')} className="border-t border-line py-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <span className="section-kicker shrink-0">{t('portalsLabel')}</span>
          <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold text-muted">
            {PORTALS.map((portal) => (
              <li key={portal} className="text-ink/85">{portal}</li>
            ))}
          </ul>
        </div>
      </section>

      <section className="border-t border-line py-14 sm:py-20 space-y-6">
        <h2 className="section-kicker">{t('howKicker')}</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line">
          {steps.map((step) => (
            <div key={step.num} className="bg-surface p-6 space-y-3">
              <span className="font-mono text-xs font-semibold tabular-nums text-accent">{step.num}</span>
              <h3 className="text-lg font-semibold tracking-tight text-ink">{step.title}</h3>
              <p className="text-sm text-muted leading-relaxed">{step.body}</p>
            </div>
          ))}
        </div>
      </section>

      <TaglineReveal text={t('taglineReveal')} />

      <footer className="border-t border-line py-12 sm:py-16 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
        <div className="space-y-2 max-w-[46ch]">
          <h2 className="text-2xl font-bold tracking-tight text-ink">{t('finalCtaTitle')}</h2>
          <p className="text-sm text-muted">{t('finalCtaBody')}</p>
          <p className="pt-2 text-xs text-muted">
            <a
              href="/privacy"
              onClick={(e) => {
                e.preventDefault();
                onOpenPrivacy();
              }}
              className="font-semibold text-ink underline underline-offset-4 hover:text-muted"
            >
              {t('privacy')}
            </a>
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenWaitlist}
          className="min-h-[48px] px-5 rounded-lg bg-accent text-on-accent text-base font-semibold inline-flex items-center gap-2 self-start sm:self-auto hover:opacity-90 ui-interactive"
        >
          <span>{t('requestAccess')}</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4" />
        </button>
      </footer>
    </div>
  );
};
