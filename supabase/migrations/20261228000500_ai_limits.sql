-- Doc Desk, stage 2: the free plan allows gemini-helium 5 requests a minute and 20 a day (AI Studio, 27 Dec 2026).
-- The site stays below that, so retries and a check by hand still fit.
alter table public.app_settings
  alter column ai_daily_limit set default 15,
  alter column ai_minute_limit set default 3;
update public.app_settings set ai_daily_limit = 15 where ai_daily_limit = 50;
update public.app_settings set ai_minute_limit = 3 where ai_minute_limit = 5;
