-- Time through Doc Desk is kept twice: the whole time with the wait for the AI, and the time a person was busy.
-- The table is still empty everywhere, so nothing has to be filled in.
alter table public.benchmark_times
  add column part text not null default 'final' check (part in ('final', 'placeholder')),
  add column kind text not null check (kind in ('clean', 'scan', 'new supplier', 'new bank account')),
  add column hands_on_seconds integer,
  add column interrupted boolean not null default false,
  add constraint hands_on_only_with_doc_desk check ((method = 'doc_desk') = (hands_on_seconds is not null)),
  add constraint hands_on_inside_the_whole check (hands_on_seconds between 1 and seconds),
  drop constraint benchmark_times_pkey,
  add primary key (part, invoice, method);

drop function public.quality_times();
-- The default keeps the site that is online now working until the new one replaces it.
create function public.quality_times(p_part text default 'final')
returns table (method text, invoices bigint, median_seconds double precision, median_hands_on double precision, mistakes bigint)
language sql stable set search_path = '' as $$
  select t.method, count(*), percentile_cont(0.5) within group (order by t.seconds),
    percentile_cont(0.5) within group (order by t.hands_on_seconds), sum(t.mistakes)
  from public.benchmark_times t where t.part = p_part group by t.method
$$;

-- The two ways next to each other, invoice by invoice, slower ones included.
create function public.quality_time_pairs(p_part text default 'final')
returns table (invoice integer, kind text, hand_seconds integer, desk_seconds integer, hands_on_seconds integer, interrupted boolean, desk_slower boolean, slower_invoices bigint)
language sql stable set search_path = '' as $$
  select h.invoice, h.kind, h.seconds, d.seconds, d.hands_on_seconds, h.interrupted or d.interrupted, d.seconds > h.seconds,
    count(*) filter (where d.seconds > h.seconds) over ()
  from public.benchmark_times h join public.benchmark_times d using (part, invoice)
  where h.part = p_part and h.method = 'hand' and d.method = 'doc_desk'
  order by h.invoice
$$;
revoke all on function public.quality_times(text), public.quality_time_pairs(text) from public, anon, authenticated;
grant execute on function public.quality_times(text), public.quality_time_pairs(text) to authenticated, service_role;
