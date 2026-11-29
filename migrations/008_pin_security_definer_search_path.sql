-- 008: Pin search_path on SECURITY DEFINER functions (prevents search_path hijacking).
-- Only sets the option; the live function bodies stay as they are.
-- Undo: ALTER FUNCTION public.handle_new_user() RESET search_path;
ALTER FUNCTION public.handle_new_user() SET search_path = public;
