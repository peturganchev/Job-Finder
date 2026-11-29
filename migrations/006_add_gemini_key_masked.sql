-- 006: Masked Gemini key the browser can read instead of the raw key.
-- Apply BEFORE deploying wave 2 (the new frontend selects this column). Safe with the old code.
-- Undo: ALTER TABLE public.user_settings DROP COLUMN gemini_api_key_masked;

ALTER TABLE public.user_settings
    ADD COLUMN IF NOT EXISTS gemini_api_key_masked TEXT GENERATED ALWAYS AS (
        CASE
            WHEN gemini_api_key IS NULL OR gemini_api_key = '' THEN NULL
            WHEN length(gemini_api_key) <= 8 THEN '***'
            ELSE left(gemini_api_key, 6) || '...' || right(gemini_api_key, 4)
        END
    ) STORED;
