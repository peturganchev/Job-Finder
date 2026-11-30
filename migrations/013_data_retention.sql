-- 013: Automated data retention for temporary/unaccepted records and stale Jobs.bg catalog rows.
-- IMPORTANT: Active user accounts (auth.users, user_settings, user_jobs) are NEVER auto-deleted.
-- Apply in Supabase Dashboard -> SQL Editor (enable the `pg_cron` extension under Database -> Extensions first if you want the weekly schedule).
-- Undo:
--   SELECT cron.unschedule('job-finder-data-retention') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'job-finder-data-retention');
--   DROP FUNCTION IF EXISTS public.enforce_data_retention();

CREATE OR REPLACE FUNCTION public.enforce_data_retention()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    deleted_waitlist INTEGER := 0;
    deleted_tasks INTEGER := 0;
    deactivated_jobs_bg INTEGER := 0;
    deleted_jobs_bg INTEGER := 0;
BEGIN
    -- 1. Unapproved/rejected waitlist requests older than 12 months
    DELETE FROM public.access_requests
     WHERE status IN ('pending', 'rejected')
       AND created_at < now() - interval '12 months';
    GET DIAGNOSTICS deleted_waitlist = ROW_COUNT;

    -- 2. Background scrape task logs older than 30 days
    DELETE FROM public.scrape_tasks
     WHERE created_at < now() - interval '30 days';
    GET DIAGNOSTICS deleted_tasks = ROW_COUNT;

    -- 3. Public Jobs.bg catalog hygiene (non-personal job postings):
    --    mark unseen listings inactive after 30 days, prune inactive rows after 180 days.
    UPDATE public.jobs_bg
       SET is_active = false,
           updated_at = now()
     WHERE is_active = true
       AND COALESCE(last_seen_at, created_at) < now() - interval '30 days';
    GET DIAGNOSTICS deactivated_jobs_bg = ROW_COUNT;

    DELETE FROM public.jobs_bg
     WHERE is_active = false
       AND COALESCE(updated_at, created_at) < now() - interval '180 days';
    GET DIAGNOSTICS deleted_jobs_bg = ROW_COUNT;

    RETURN jsonb_build_object(
        'ran_at', now(),
        'deleted_waitlist', deleted_waitlist,
        'deleted_tasks', deleted_tasks,
        'deactivated_jobs_bg', deactivated_jobs_bg,
        'deleted_jobs_bg', deleted_jobs_bg
    );
END;
$$;

-- Restrict direct execution via public API roles; run only via pg_cron or service role / SQL Editor.
REVOKE ALL ON FUNCTION public.enforce_data_retention() FROM PUBLIC, anon, authenticated;

-- Schedule weekly every Sunday at 04:00 UTC if pg_cron is installed.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        PERFORM cron.unschedule(jobid)
           FROM cron.job
          WHERE jobname = 'job-finder-data-retention';

        PERFORM cron.schedule(
            'job-finder-data-retention',
            '0 4 * * 0',
            'SELECT public.enforce_data_retention();'
        );
    END IF;
END $$;
