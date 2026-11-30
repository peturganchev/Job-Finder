import { defineStrings } from '..';

export const privacyStrings = defineStrings({
  en: {
    back: 'Back',
    eyebrow: 'Job-Finder · Privacy Policy',
    title: 'Privacy Policy',
    updated: 'Last updated: 30 November 2026',
    intro:
      'Job-Finder (job-finder.archevyn.dev), operated by Archevyn, helps you search, track, and evaluate job postings. This page explains clearly what personal data is stored, how it is protected, and how long it is kept.',
    s1Title: '1. Data We Store',
    s1Account: 'Account data: your email address and authentication record managed by Supabase Auth.',
    s1Profile: 'Profile & CV: optional profile fields, skills, target roles, and roadmap progress you choose to enter or extract from a CV. Uploaded PDF files are parsed in memory and are not stored on disk.',
    s1Jobs: 'Saved jobs & cover letters: application stages, AI match summaries, and cover letters linked to your account.',
    s1Key: 'Gemini API key (BYOK): if you add your own Google Gemini API key, it is stored in Supabase and readable only by the backend server (blocked from browser reads via column-level database permissions).',
    s1Waitlist: 'Waitlist requests: name, email address, and optional note submitted via the access request form.',
    s2Title: '2. How Your Data Is Used & Third-Party Processors',
    s2Body:
      'Your data is used strictly to run Job-Finder for your own account. We never sell data, run ads, or use tracking cookies. Infrastructure processors:',
    s2Supabase: 'Supabase (PostgreSQL & Auth): stores account and application data with per-user Row Level Security (RLS).',
    s2Cloudflare: 'Cloudflare: serves the web application and proxies API traffic over HTTPS.',
    s2Render: 'Render: hosts the FastAPI backend that runs job searches and AI requests.',
    s2Gemini: 'Google Gemini API (optional, BYOK): receives job descriptions, your CV text, or questionnaire answers only when you trigger CV parsing, job matching, keyword suggestions, or cover letter generation using your own key.',
    s3Title: '3. Data Retention',
    s3Accounts: 'User accounts, profiles, saved jobs & roadmaps: kept for as long as your account remains active — we do not automatically delete active user accounts after 12 months. You can request full deletion at any time.',
    s3Waitlist: 'Unapproved or rejected waitlist requests: automatically deleted after 12 months.',
    s3Logs: 'Background scan logs: automatically deleted after 30 days.',
    s4Title: '4. Cookies & Local Storage',
    s4Body:
      'Job-Finder does not use third-party advertising or analytics cookies. Your browser stores only essential local state (authentication session, light/dark theme, EN/BG language, and your local search tags).',
    s5Title: '5. Your Rights (GDPR Art. 15–20)',
    s5Body:
      'You have the right to access, export, correct, or permanently delete your personal data at any time. Deleting your account removes all associated settings, saved jobs, cover letters, and logs via cascading deletion.',
    s5ContactPrefix: 'To request data export or account deletion, email:',
    s5ContactSuffix: 'We respond within 30 days.',
  },
  bg: {
    back: 'Назад',
    eyebrow: 'Job-Finder · Политика за поверителност',
    title: 'Политика за поверителност',
    updated: 'Последна актуализация: 30 ноември 2026',
    intro:
      'Job-Finder (job-finder.archevyn.dev), поддържан от Archevyn, ти помага да търсиш, следиш и оценяваш обяви за работа. Тази страница описва ясно какви лични данни се пазят, как са защитени и за какъв срок.',
    s1Title: '1. Какви данни съхраняваме',
    s1Account: 'Данни за акаунта: твоят имейл адрес и регистрация, управлявани от Supabase Auth.',
    s1Profile: 'Профил и CV: по желание попълнени умения, целеви роли и прогрес по пътната карта. Качените PDF файлове се четат само в паметта за извличане на текста и не се записват на диска.',
    s1Jobs: 'Обяви и мотивационни писма: статуси на кандидатури, AI оценки и генерирани писма, свързани с твоя акаунт.',
    s1Key: 'Gemini API ключ (BYOK): ако добавиш свой Google Gemini API ключ, той се пази в Supabase и може да се чете единствено от бекенд сървъра (браузърът няма достъп до него чрез column-level права в базата).',
    s1Waitlist: 'Заявки за достъп (Waitlist): име, имейл и бележка от формата за ранен достъп.',
    s2Title: '2. Как ползваме данните и външни доставчици',
    s2Body:
      'Данните се ползват единствено за работата на Job-Finder за твоя акаунт. Не продаваме данни, няма реклами и няма тракинг бисквитки. Инфраструктурни доставчици:',
    s2Supabase: 'Supabase (PostgreSQL & Auth): съхранява данните с изолация по потребител чрез Row Level Security (RLS).',
    s2Cloudflare: 'Cloudflare: хоства уеб интерфейса и препраща API заявките криптирано по HTTPS.',
    s2Render: 'Render: хоства FastAPI бекенда за търсене и AI анализ.',
    s2Gemini: 'Google Gemini API (по желание, BYOK): получава текст от CV, описания на обяви или отговори от въпросника само когато ти пуснеш анализ с твоя собствен ключ.',
    s3Title: '3. Срокове за съхранение',
    s3Accounts: 'Потребителски акаунти, профили, запазени обяви и пътна карта: пазят се докато акаунтът ти съществува — НЕ изтриваме автоматично активни акаунти след 12 месеца. Можеш да поискаш пълно изтриване по всяко време.',
    s3Waitlist: 'Неодобрени или отказани waitlist заявки: изтриват се автоматично след 12 месеца.',
    s3Logs: 'Логове от фонови сканирания: изтриват се автоматично след 30 дни.',
    s4Title: '4. Бисквитки и локално хранилище',
    s4Body:
      'Job-Finder не използва рекламни или аналитични бисквитки на трети страни. В браузъра се пазят само технически необходими настройки (сесия за вход, светла/тъмна тема, език EN/BG и таговете ти за търсене).',
    s5Title: '5. Твоите права (GDPR чл. 15–20)',
    s5Body:
      'Имаш право по всяко време да поискаш достъп, експорт, корекция или пълно изтриване на личните си данни. При изтриване на акаунта всички свързани настройки, обяви, писма и логове се премахват автоматично (cascading delete).',
    s5ContactPrefix: 'За експорт или изтриване на данни пиши на:',
    s5ContactSuffix: 'Отговаряме в рамките на 30 дни.',
  },
});
