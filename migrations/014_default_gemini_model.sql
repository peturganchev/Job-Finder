-- 014: Normalize default gemini_model to full Antigravity model ID (60 req/hr).
-- Undo: ALTER TABLE public.user_settings ALTER COLUMN gemini_model SET DEFAULT 'antigravity';
ALTER TABLE public.user_settings ALTER COLUMN gemini_model SET DEFAULT 'antigravity-preview-latest';
