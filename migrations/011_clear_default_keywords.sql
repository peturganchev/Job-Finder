-- New accounts start with no search keywords or title blacklist; the user picks them
-- (or uses the AI helper). Existing rows are left untouched.
ALTER TABLE public.user_settings ALTER COLUMN keywords SET DEFAULT '[]'::jsonb;
ALTER TABLE public.user_settings ALTER COLUMN blacklist_titles SET DEFAULT '[]'::jsonb;
