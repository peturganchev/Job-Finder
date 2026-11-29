-- 007: End users can no longer read gemini_api_key; only the backend (service role) reads it.
-- Apply AFTER the wave-2 backend and frontend are deployed (old code selects '*' and would fail).
-- Requires SUPABASE_SERVICE_ROLE_KEY on the backend and for run.py: a user JWT cannot read the key.
-- New user_settings columns must be granted to authenticated explicitly from now on.
-- Undo: GRANT SELECT ON public.user_settings TO authenticated;

BEGIN;
REVOKE SELECT ON public.user_settings FROM anon, authenticated;
DO $$
DECLARE cols TEXT;
BEGIN
    SELECT string_agg(quote_ident(column_name), ', ')
      INTO cols
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'user_settings' AND column_name <> 'gemini_api_key';
    EXECUTE format('GRANT SELECT (%s) ON public.user_settings TO authenticated', cols);
END $$;
COMMIT;
