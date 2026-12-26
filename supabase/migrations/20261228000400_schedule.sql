-- Doc Desk, stage 2: retries that do not need anyone's computer.
create extension if not exists pg_cron;
create extension if not exists pg_net;
create extension if not exists pgcrypto with schema extensions;

-- Sends one signed request to the site. The key itself is never sent: pg_net keeps headers in a table.
-- Until both secrets are in Vault, this does nothing. It also stays silent when there is no work.
create function private.call_jobs() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
  v_url text;
  v_time text := floor(extract(epoch from clock_timestamp()))::bigint::text;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'jobs_signing_key';
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'jobs_url';
  if coalesce(v_key, '') = '' or coalesce(v_url, '') = '' then return null; end if;
  if not exists (
    select 1 from public.documents d where d.scope <> 'sample' and d.file_path is not null
      and ((d.status = 'received' and (d.next_attempt_at is null or d.next_attempt_at <= now()))
        or (d.status = 'extracting' and d.claimed_at < now() - interval '10 minutes'))
    union all
    select 1 from public.uploads u where u.created_at < now() - interval '10 minutes'
  ) then return null; end if;
  return net.http_post(
    url := v_url,
    body := '{"job":"retry"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'X-Docdesk-Time', v_time,
      'X-Docdesk-Signature', encode(extensions.hmac(v_time || '.retry', v_key, 'sha256'), 'hex')),
    timeout_milliseconds := 10000
  );
end $$;
revoke all on function private.call_jobs() from public, anon, authenticated;

select cron.schedule('docdesk-retry', '*/5 * * * *', 'select private.call_jobs()');
select cron.schedule('docdesk-cron-log', '17 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
