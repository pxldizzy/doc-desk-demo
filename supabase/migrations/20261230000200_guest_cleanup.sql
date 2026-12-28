-- Doc Desk, stage 4: once an hour the database forgets guests whose 24 hours are over. Needs neither the site nor a computer.
create function private.cleanup_guests() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_old uuid[];
begin
  select coalesce(array_agg(g.user_id), '{}') into v_old
    from public.guests g join public.profiles p on p.user_id = g.user_id and p.role = 'guest'
    where g.expires_at <= now();
  if exists (select 1 from public.profiles where role = 'owner' and user_id = any (v_old)) then
    raise exception 'The cleanup never removes the owner';
  end if;
  -- The invoices go first, because they point to the suppliers of the same guest. Demo files are shared and stay.
  delete from public.documents where scope = 'guest' and guest_id = any (v_old);
  delete from public.suppliers where scope = 'guest' and guest_id = any (v_old);
  delete from auth.users where id = any (v_old);
  -- An account whose opening broke halfway has no role and no documents.
  delete from auth.users u where u.raw_app_meta_data ->> 'guest' = 'true' and u.created_at < now() - interval '24 hours'
    and not exists (select 1 from public.profiles p where p.user_id = u.id);
  delete from public.guest_starts where created_at < now() - interval '24 hours';
  return cardinality(v_old);
end $$;
revoke all on function private.cleanup_guests() from public, anon, authenticated;

select cron.schedule('docdesk-guest-cleanup', '23 * * * *', 'select private.cleanup_guests()');
