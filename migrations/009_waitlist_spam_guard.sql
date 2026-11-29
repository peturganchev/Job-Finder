-- 009: Waitlist spam guard for public.access_requests (anyone may INSERT via the anon key).
-- One request per email (case-insensitive), length limits, and a global cap of new requests
-- per hour. Existing rows are left as they are (NOT VALID / trigger only on new inserts).
-- Undo:
--   DROP TRIGGER IF EXISTS access_requests_guard ON public.access_requests;
--   DROP FUNCTION IF EXISTS public.guard_access_request();
--   ALTER TABLE public.access_requests DROP CONSTRAINT IF EXISTS access_requests_lengths;

BEGIN;
ALTER TABLE public.access_requests DROP CONSTRAINT IF EXISTS access_requests_lengths;
ALTER TABLE public.access_requests
    ADD CONSTRAINT access_requests_lengths CHECK (
        length(email) <= 254 AND length(full_name) <= 120 AND coalesce(length(notes), 0) <= 1000
    ) NOT VALID;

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
COMMIT;
