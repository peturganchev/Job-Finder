-- 010: Admin is decided by app_metadata.role = 'admin' (server-controlled) instead of the email
-- claim. Sets the role on the existing admin account and switches the access_requests policies.
-- Apply BEFORE deploying wave 4; then the admin signs out and in again so the JWT carries the role.
-- Undo: re-create the three "Allow admin ..." policies from migrations/004 (email-based).

BEGIN;
UPDATE auth.users
   SET raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role": "admin"}'::jsonb
 WHERE lower(email) = 'peturganchev93@gmail.com' AND email_confirmed_at IS NOT NULL;

DROP POLICY IF EXISTS "Allow admin read access_requests" ON public.access_requests;
DROP POLICY IF EXISTS "Allow admin update access_requests" ON public.access_requests;
DROP POLICY IF EXISTS "Allow admin delete access_requests" ON public.access_requests;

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
COMMIT;
