-- New accounts get the remote sources (Himalayas, Remote OK, We Work Remotely) enabled.
-- Existing rows are untouched: those users turn them on in Настройки → Източници.
ALTER TABLE public.user_settings ALTER COLUMN sources SET DEFAULT
  '{"dev_bg": true, "jobs_bg": true, "linkedin": true, "euremotejobs": true, "hackernews": true, "himalayas": true, "remoteok": true, "weworkremotely": true}'::jsonb;
