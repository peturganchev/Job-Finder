import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { useT } from '../i18n';
import { privacyStrings } from '../i18n/strings/privacy';

interface PrivacyViewProps {
  onBack: () => void;
}

const sectionCard = 'rounded-lg border border-line bg-surface p-6 space-y-3';
const sectionTitle = 'text-base font-bold text-ink';

export const PrivacyView: React.FC<PrivacyViewProps> = ({ onBack }) => {
  const t = useT(privacyStrings);

  return (
    <article className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6 font-sans text-ink">
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 inline-flex min-h-[44px] items-center gap-2 rounded px-2 text-sm font-semibold text-muted hover:bg-subtle hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
      >
        <ArrowLeft aria-hidden="true" className="h-4 w-4" />
        <span>{t('back')}</span>
      </button>

      <header className="space-y-2 border-b border-line pb-6">
        <p className="text-[13px] font-semibold uppercase tracking-wider text-muted">{t('eyebrow')}</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight leading-tight">{t('title')}</h1>
        <p className="text-sm font-mono text-muted">{t('updated')}</p>
        <p className="pt-2 text-base text-muted leading-relaxed max-w-[65ch]">{t('intro')}</p>
      </header>

      <section className={sectionCard}>
        <h2 className={sectionTitle}>{t('s1Title')}</h2>
        <ul className="list-disc pl-5 space-y-2 text-sm sm:text-base text-muted leading-relaxed">
          <li>{t('s1Account')}</li>
          <li>{t('s1Profile')}</li>
          <li>{t('s1Jobs')}</li>
          <li>{t('s1Key')}</li>
          <li>{t('s1Waitlist')}</li>
        </ul>
      </section>

      <section className={sectionCard}>
        <h2 className={sectionTitle}>{t('s2Title')}</h2>
        <p className="text-sm sm:text-base text-muted leading-relaxed">{t('s2Body')}</p>
        <ul className="list-disc pl-5 space-y-2 text-sm sm:text-base text-muted leading-relaxed">
          <li>{t('s2Supabase')}</li>
          <li>{t('s2Cloudflare')}</li>
          <li>{t('s2Render')}</li>
          <li>{t('s2Gemini')}</li>
        </ul>
      </section>

      <section className={sectionCard}>
        <h2 className={sectionTitle}>{t('s3Title')}</h2>
        <ul className="list-disc pl-5 space-y-2 text-sm sm:text-base text-muted leading-relaxed">
          <li className="text-ink font-medium">{t('s3Accounts')}</li>
          <li>{t('s3Waitlist')}</li>
          <li>{t('s3Logs')}</li>
        </ul>
      </section>

      <section className={sectionCard}>
        <h2 className={sectionTitle}>{t('s4Title')}</h2>
        <p className="text-sm sm:text-base text-muted leading-relaxed">{t('s4Body')}</p>
      </section>

      <section className={sectionCard}>
        <h2 className={sectionTitle}>{t('s5Title')}</h2>
        <p className="text-sm sm:text-base text-muted leading-relaxed">{t('s5Body')}</p>
        <p className="text-sm sm:text-base text-muted leading-relaxed">
          {t('s5ContactPrefix')}{' '}
          <a
            href="mailto:support@archevyn.dev"
            className="font-semibold text-ink underline underline-offset-[3px]"
          >
            support@archevyn.dev
          </a>
          . {t('s5ContactSuffix')}
        </p>
      </section>
    </article>
  );
};
