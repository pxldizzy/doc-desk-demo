-- A tiny request sent on a schedule so the free Supabase project is not paused for inactivity.
-- The only thing the database answers without sign-in. Reads no tables, returns the current time.
create function public.keep_alive() returns timestamptz
language sql volatile set search_path = '' as $$ select now() $$;

revoke all on function public.keep_alive() from public, authenticated;
grant execute on function public.keep_alive() to anon;
