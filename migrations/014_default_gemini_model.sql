-- 014: Default new accounts to gemini-2.5-flash (fast GA model).
-- Users can still choose antigravity-preview-latest or any available model in Settings.
-- Undo: ALTER TABLE public.user_settings ALTER COLUMN gemini_model SET DEFAULT 'antigravity';
ALTER TABLE public.user_settings ALTER COLUMN gemini_model SET DEFAULT 'gemini-2.5-flash';
