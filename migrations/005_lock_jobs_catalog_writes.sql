-- 005: The shared jobs catalog is written only by the backend (service role, which bypasses RLS).
-- Previously any authenticated user could INSERT/UPDATE any row (USING/WITH CHECK true),
-- allowing tampering with URLs/descriptions seen by every user.
-- Undo: re-create the two policies from migrations/004 (lines "Allow insert jobs" / "Allow update jobs").

DROP POLICY IF EXISTS "Allow insert jobs" ON public.jobs;
DROP POLICY IF EXISTS "Allow authenticated users to insert jobs" ON public.jobs;
DROP POLICY IF EXISTS "Allow authenticated users to update jobs" ON public.jobs;
DROP POLICY IF EXISTS "Allow update jobs" ON public.jobs;
