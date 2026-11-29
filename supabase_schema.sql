-- ==============================================================================
-- Job Finder & Intelligence: Supabase Database Schema
-- Run this in the Supabase Dashboard -> SQL Editor
-- ==============================================================================

-- 1. Enable UUID Extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 2. Глобален пул от обяви (Shared Jobs Pool)
CREATE TABLE IF NOT EXISTS public.jobs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    source TEXT NOT NULL,
    job_id TEXT NOT NULL,
    title TEXT NOT NULL,
    company TEXT NOT NULL,
    location TEXT NOT NULL,
    url TEXT UNIQUE NOT NULL,
    salary TEXT,
    posted_date TEXT,
    description TEXT,
    search_keyword TEXT,
    scraped_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Индекси за бързо търсене и филтриране
CREATE INDEX IF NOT EXISTS idx_jobs_url ON public.jobs(url);
CREATE INDEX IF NOT EXISTS idx_jobs_source ON public.jobs(source);
CREATE INDEX IF NOT EXISTS idx_jobs_scraped_at ON public.jobs(scraped_at DESC);

-- 3. Персонални взаимодействия с обяви (User-Job Interactions)
-- Всеки потребител има свой собствен статус, бележки и AI оценки за дадена обява
CREATE TABLE IF NOT EXISTS public.user_jobs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    job_id UUID REFERENCES public.jobs(id) ON DELETE CASCADE NOT NULL,
    status TEXT NOT NULL DEFAULT 'new', -- 'new', 'applied', 'interview', 'offer', 'rejected', 'saved'
    match_score INTEGER,
    ai_summary TEXT,
    matched_skills JSONB DEFAULT '[]'::jsonb,
    missing_skills JSONB DEFAULT '[]'::jsonb,
    cover_letter TEXT,
    notes TEXT,
    notified BOOLEAN DEFAULT FALSE,
    notified_at TIMESTAMP WITH TIME ZONE,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    UNIQUE(user_id, job_id)
);

CREATE INDEX IF NOT EXISTS idx_user_jobs_user_id ON public.user_jobs(user_id);
CREATE INDEX IF NOT EXISTS idx_user_jobs_status ON public.user_jobs(status);
CREATE INDEX IF NOT EXISTS idx_user_jobs_score ON public.user_jobs(match_score DESC);

-- 4. Лични потребителски настройки & Gemini API ключове
CREATE TABLE IF NOT EXISTS public.user_settings (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    gemini_api_key TEXT,
    gemini_model TEXT DEFAULT 'antigravity',
    keywords JSONB DEFAULT '["AI Engineer", "Agentic", "LLM", "Generative AI"]'::jsonb,
    location TEXT DEFAULT 'Bulgaria',
    remote_location TEXT DEFAULT 'Worldwide',
    sources JSONB DEFAULT '{"dev_bg": true, "jobs_bg": true, "linkedin": true, "euremotejobs": true, "hackernews": true}'::jsonb,
    blacklist_titles JSONB DEFAULT '["Python Developer", "Python Dev", "Backend", "Frontend"]'::jsonb,
    blacklist_companies JSONB DEFAULT '[]'::jsonb,
    roadmap_progress JSONB DEFAULT '{}'::jsonb,
    profile_data JSONB DEFAULT '{}'::jsonb,
    ui_mode TEXT DEFAULT 'simple',
    theme TEXT DEFAULT 'dark',
    max_jobs_per_source INTEGER DEFAULT 25,
    gemini_api_key_masked TEXT GENERATED ALWAYS AS (
        CASE
            WHEN gemini_api_key IS NULL OR gemini_api_key = '' THEN NULL
            WHEN length(gemini_api_key) <= 8 THEN '***'
            ELSE left(gemini_api_key, 6) || '...' || right(gemini_api_key, 4)
        END
    ) STORED,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 5. Опашка за задачи за скрейпване (Scrape Tasks Queue)
CREATE TABLE IF NOT EXISTS public.scrape_tasks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    task_id TEXT UNIQUE,
    user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'running', 'completed', 'failed'
    progress INTEGER DEFAULT 0,
    logs JSONB DEFAULT '[]'::jsonb,
    jobs_found INTEGER DEFAULT 0,
    sources JSONB DEFAULT '[]'::jsonb,
    keywords JSONB DEFAULT '[]'::jsonb,
    clean_choice TEXT DEFAULT 'keep_existing',
    log TEXT DEFAULT '',
    error_message TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_scrape_tasks_status ON public.scrape_tasks(status);
CREATE INDEX IF NOT EXISTS idx_scrape_tasks_task_id ON public.scrape_tasks(task_id);

-- ==============================================================================
-- 6. Row Level Security (RLS) Политики за сигурност
-- ==============================================================================

-- Активиране на RLS за всички таблици
ALTER TABLE public.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scrape_tasks ENABLE ROW LEVEL SECURITY;

-- 6.1. Политики за 'jobs'
DROP POLICY IF EXISTS "Allow authenticated users to read jobs" ON public.jobs;
DROP POLICY IF EXISTS "Allow authenticated users to insert jobs" ON public.jobs;
DROP POLICY IF EXISTS "Allow authenticated users to update jobs" ON public.jobs;
DROP POLICY IF EXISTS "Allow read jobs" ON public.jobs;
DROP POLICY IF EXISTS "Allow insert jobs" ON public.jobs;
DROP POLICY IF EXISTS "Allow update jobs" ON public.jobs;

CREATE POLICY "Allow read jobs"
    ON public.jobs FOR SELECT
    TO anon, authenticated
    USING (true);

-- No INSERT/UPDATE policies: the catalog is written only by the backend service role.

-- 6.2. Политики за 'user_jobs'
DROP POLICY IF EXISTS "Users can only read own job interactions" ON public.user_jobs;
DROP POLICY IF EXISTS "Users can only insert own job interactions" ON public.user_jobs;
DROP POLICY IF EXISTS "Users can only update own job interactions" ON public.user_jobs;
DROP POLICY IF EXISTS "Users can only delete own job interactions" ON public.user_jobs;
DROP POLICY IF EXISTS "Allow read user_jobs" ON public.user_jobs;
DROP POLICY IF EXISTS "Allow insert user_jobs" ON public.user_jobs;
DROP POLICY IF EXISTS "Allow update user_jobs" ON public.user_jobs;
DROP POLICY IF EXISTS "Allow delete user_jobs" ON public.user_jobs;

CREATE POLICY "Users can only read own job interactions"
    ON public.user_jobs FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can only insert own job interactions"
    ON public.user_jobs FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can only update own job interactions"
    ON public.user_jobs FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can only delete own job interactions"
    ON public.user_jobs FOR DELETE
    TO authenticated
    USING (auth.uid() = user_id);

-- 6.3. Политики за 'user_settings': Всеки потребител вижда/променя САМО своя API ключ и настройки
CREATE POLICY "Users can only read own settings"
    ON public.user_settings FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can only insert/update own settings"
    ON public.user_settings FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can only update own settings"
    ON public.user_settings FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id);

-- 6.3.1. gemini_api_key се чете само от бекенда (service role); браузърът вижда gemini_api_key_masked
REVOKE SELECT ON public.user_settings FROM anon, authenticated;
GRANT SELECT (
    user_id, gemini_api_key_masked, gemini_model, keywords, location, remote_location, sources,
    blacklist_titles, blacklist_companies, roadmap_progress, profile_data, ui_mode, theme,
    max_jobs_per_source, created_at, updated_at
) ON public.user_settings TO authenticated;

-- 6.4. Политики за 'scrape_tasks'
CREATE POLICY "Users can read own tasks"
    ON public.scrape_tasks FOR SELECT
    TO authenticated
    USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own tasks"
    ON public.scrape_tasks FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own tasks"
    ON public.scrape_tasks FOR UPDATE
    TO authenticated
    USING (auth.uid() = user_id);

-- 7. Автоматичен Trigger: Създаване на начален профил в user_settings при регистрация
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO public.user_settings (user_id)
    VALUES (NEW.id)
    ON CONFLICT (user_id) DO NOTHING;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 8. Таблица 'access_requests' за форма за заявка за достъп / списък на чакащи (Waitlist)
CREATE TABLE IF NOT EXISTS public.access_requests (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'approved', 'rejected'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Индекси
CREATE INDEX IF NOT EXISTS idx_access_requests_email ON public.access_requests(email);
CREATE INDEX IF NOT EXISTS idx_access_requests_status ON public.access_requests(status);
CREATE INDEX IF NOT EXISTS idx_access_requests_created_at ON public.access_requests(created_at DESC);

-- RLS за 'access_requests'
ALTER TABLE public.access_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public insert on access_requests" ON public.access_requests;
DROP POLICY IF EXISTS "Allow public read access_requests" ON public.access_requests;
DROP POLICY IF EXISTS "Allow authenticated read access_requests" ON public.access_requests;
DROP POLICY IF EXISTS "Allow update access_requests" ON public.access_requests;
DROP POLICY IF EXISTS "Allow authenticated update access_requests" ON public.access_requests;
DROP POLICY IF EXISTS "Allow delete access_requests" ON public.access_requests;
DROP POLICY IF EXISTS "Allow authenticated delete access_requests" ON public.access_requests;

CREATE POLICY "Allow public insert on access_requests"
    ON public.access_requests FOR INSERT
    TO anon, authenticated
    WITH CHECK (status = 'pending');

-- Admin = app_metadata.role 'admin' (migration 010)
CREATE POLICY "Allow admin read access_requests"
    ON public.access_requests FOR SELECT
    TO authenticated
    USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

CREATE POLICY "Allow admin update access_requests"
    ON public.access_requests FOR UPDATE
    TO authenticated
    USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
    WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

CREATE POLICY "Allow admin delete access_requests"
    ON public.access_requests FOR DELETE
    TO authenticated
    USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');
-- Waitlist spam guard (migration 009)
ALTER TABLE public.access_requests DROP CONSTRAINT IF EXISTS access_requests_lengths;

ALTER TABLE public.access_requests
    ADD CONSTRAINT access_requests_lengths CHECK (
        length(email) <= 254 AND length(full_name) <= 120 AND coalesce(length(notes), 0) <= 1000
    );

CREATE OR REPLACE FUNCTION public.guard_access_request()
RETURNS TRIGGER AS $$
BEGIN
    NEW.email := lower(trim(NEW.email));
    IF EXISTS (SELECT 1 FROM public.access_requests WHERE lower(email) = NEW.email) THEN
        RAISE EXCEPTION 'Вече има заявка за този имейл.' USING ERRCODE = '23505';
    END IF;
    IF (SELECT count(*) FROM public.access_requests WHERE created_at > now() - interval '1 hour') >= 30 THEN
        RAISE EXCEPTION 'Твърде много заявки в момента. Опитайте по-късно.' USING ERRCODE = '54000';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS access_requests_guard ON public.access_requests;
CREATE TRIGGER access_requests_guard
    BEFORE INSERT ON public.access_requests
    FOR EACH ROW EXECUTE FUNCTION public.guard_access_request();

CREATE OR REPLACE FUNCTION public.enforce_waitlist_approval()
RETURNS TRIGGER AS $$
BEGIN
    IF lower(NEW.email) = 'peturganchev93@gmail.com' OR EXISTS (
        SELECT 1 FROM public.access_requests
        WHERE lower(email) = lower(NEW.email) AND status = 'approved'
    ) THEN
        RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Email % is not approved on the waitlist', NEW.email;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS check_waitlist_before_signup ON auth.users;
CREATE TRIGGER check_waitlist_before_signup
    BEFORE INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.enforce_waitlist_approval();

-- ==============================================================================
-- 9. Глобален каталог 'jobs_bg' (Jobs.bg Master Pool & Categories)
-- ==============================================================================
CREATE TABLE IF NOT EXISTS public.jobs_bg (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    job_id TEXT,
    url TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    company TEXT NOT NULL,
    location TEXT,
    salary TEXT,
    description TEXT,
    skills JSONB DEFAULT '[]'::jsonb,
    category TEXT,
    posted_date TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    last_seen_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_jobs_bg_url ON public.jobs_bg(url);
CREATE INDEX IF NOT EXISTS idx_jobs_bg_active ON public.jobs_bg(is_active);
CREATE INDEX IF NOT EXISTS idx_jobs_bg_category ON public.jobs_bg(category);
CREATE INDEX IF NOT EXISTS idx_jobs_bg_created_at ON public.jobs_bg(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_jobs_bg_skills ON public.jobs_bg USING GIN(skills);

ALTER TABLE public.jobs_bg ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow public read on jobs_bg" ON public.jobs_bg;
CREATE POLICY "Allow public read on jobs_bg" 
ON public.jobs_bg FOR SELECT 
USING (true);

DROP POLICY IF EXISTS "Allow authenticated insert on jobs_bg" ON public.jobs_bg;
DROP POLICY IF EXISTS "Allow authenticated update on jobs_bg" ON public.jobs_bg;

