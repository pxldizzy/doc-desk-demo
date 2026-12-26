-- Doc Desk, stage 2: the free plan allows gemini-3.5-flash-lite 15 requests a minute and 500 a day (AI Studio, 27 Dec 2026).
-- That limit is shared by the whole Google project and another app uses it too, so the site takes only a part of it.
alter table public.app_settings
  alter column ai_daily_limit set default 100,
  alter column ai_minute_limit set default 5;
update public.app_settings set ai_daily_limit = 100, ai_minute_limit = 5;
