-- Doc Desk, stage 1: every number on Overview and every row in Queue comes from here.
-- All functions run with the rights of the person asking, so row level security applies.

-- Sample data lives on its own fixed date, everything else on the real clock.
create function public.scope_now(p_scope public.doc_scope) returns timestamptz
language sql stable set search_path = '' as $$
  select case when p_scope = 'sample'
    then (select sample_now from public.app_settings) else now() end
$$;

create function public.app_timezone() returns text
language sql stable set search_path = '' as $$
  select coalesce((select timezone from public.app_settings), 'UTC')
$$;

create view public.document_rows with (security_invoker = true) as
select
  d.id, d.scope, d.status, d.source, d.file_name, d.primary_reason, d.reject_reason,
  d.received_at, d.decided_at, d.outcome_at, d.next_attempt_at,
  s.name as supplier_name,
  i.invoice_number, i.issue_date, i.currency, i.total,
  c.message as reason_message,
  coalesce(d.primary_reason = 'bank_changed', false) as is_bank_change,
  (d.outcome_at at time zone public.app_timezone())::date as outcome_day,
  extract(epoch from public.scope_now(d.scope) - d.received_at)::bigint as age_seconds,
  extract(epoch from d.decided_at - d.received_at)::bigint as decision_seconds
from public.documents d
left join public.suppliers s on s.id = d.supplier_id
left join public.invoices i on i.document_id = d.id
left join public.checks c on c.document_id = d.id and c.code = d.primary_reason;

-- Period = the last N calendar days including today, in the app time zone.
create function public.period_start(p_scope public.doc_scope, p_days integer) returns date
language sql stable set search_path = '' as $$
  select (public.scope_now(p_scope) at time zone public.app_timezone())::date - (p_days - 1)
$$;

-- The single filter behind both the Queue table and its tab counters.
create function public.queue_documents(
  p_scope public.doc_scope,
  p_search text default null,
  p_reason public.check_code default null,
  p_days integer default null,
  p_day date default null,
  p_decided_only boolean default false
) returns setof public.document_rows
language sql stable set search_path = '' as $$
  select r.* from public.document_rows r
  where r.scope = p_scope
    and (coalesce(p_search, '') = ''
         or strpos(lower(coalesce(r.supplier_name, '')), lower(p_search)) > 0
         or strpos(lower(coalesce(r.invoice_number, '')), lower(p_search)) > 0)
    and (p_reason is null or r.primary_reason = p_reason)
    and (p_days is null or r.outcome_day >= public.period_start(p_scope, p_days))
    and (p_day is null or r.outcome_day = p_day)
    and (not p_decided_only or r.decided_at is not null)
$$;

-- Documents waiting for a person have no outcome date yet, so the Review counter
-- ignores the date filters. The Review tab link drops them too.
create function public.queue_counts(
  p_scope public.doc_scope,
  p_search text default null,
  p_reason public.check_code default null,
  p_days integer default null,
  p_day date default null,
  p_decided_only boolean default false
) returns table (
  review bigint, auto_approved bigint, approved bigint, rejected bigint, failed bigint, all_documents bigint
)
language sql stable set search_path = '' as $$
  select
    (select count(*) from public.queue_documents(p_scope, p_search, p_reason) w
      where w.status = 'needs_review'),
    count(*) filter (where q.status = 'auto_approved'),
    count(*) filter (where q.status = 'approved'),
    count(*) filter (where q.status = 'rejected'),
    count(*) filter (where q.status = 'failed'),
    count(*)
  from public.queue_documents(p_scope, p_search, p_reason, p_days, p_day, p_decided_only) q
$$;

create function public.overview_waiting(p_scope public.doc_scope)
returns table (waiting bigint, oldest_age_seconds bigint)
language sql stable set search_path = '' as $$
  select count(*), max(age_seconds)
  from public.document_rows where scope = p_scope and status = 'needs_review'
$$;

create function public.overview_period(p_scope public.doc_scope, p_days integer)
returns table (
  processed bigint, no_touch bigint, median_seconds double precision,
  previous_processed bigint, has_previous boolean
)
language sql stable set search_path = '' as $$
  with bounds as (
    select public.period_start(p_scope, p_days) as starts,
           public.period_start(p_scope, p_days * 2) as previous_starts
  ), decided as (
    select r.* from public.document_rows r where r.scope = p_scope and r.decided_at is not null
  )
  select
    count(*) filter (where d.outcome_day >= b.starts),
    count(*) filter (where d.outcome_day >= b.starts and d.status = 'auto_approved'),
    percentile_cont(0.5) within group (order by d.decision_seconds)
      filter (where d.outcome_day >= b.starts),
    count(*) filter (where d.outcome_day >= b.previous_starts and d.outcome_day < b.starts),
    -- A comparison is fair only if history covers the whole previous period.
    coalesce((select min((r.received_at at time zone public.app_timezone())::date)
              from public.document_rows r where r.scope = p_scope) <= max(b.previous_starts), false)
  from bounds b left join decided d on true
$$;

create function public.overview_per_day(p_scope public.doc_scope, p_days integer)
returns table (day date, auto_approved bigint, reviewed bigint, rejected bigint, failed bigint)
language sql stable set search_path = '' as $$
  select g.day::date,
    count(r.id) filter (where r.status = 'auto_approved'),
    count(r.id) filter (where r.status = 'approved'),
    count(r.id) filter (where r.status = 'rejected'),
    count(r.id) filter (where r.status = 'failed')
  from generate_series(
    public.period_start(p_scope, p_days)::timestamp,
    public.period_start(p_scope, 1)::timestamp,
    interval '1 day') as g (day)
  left join public.document_rows r on r.scope = p_scope and r.outcome_day = g.day::date
  group by g.day order by g.day
$$;

create function public.overview_reasons(p_scope public.doc_scope)
returns table (reason public.check_code, documents bigint)
language sql stable set search_path = '' as $$
  select primary_reason, count(*) from public.document_rows
  where scope = p_scope and status = 'needs_review'
  group by primary_reason order by count(*) desc, primary_reason
$$;

revoke all on public.document_rows from anon, authenticated;
grant select on public.document_rows to authenticated, service_role;
revoke all on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.scope_now(public.doc_scope),
  public.app_timezone(),
  public.period_start(public.doc_scope, integer),
  public.queue_documents(public.doc_scope, text, public.check_code, integer, date, boolean),
  public.queue_counts(public.doc_scope, text, public.check_code, integer, date, boolean),
  public.overview_waiting(public.doc_scope),
  public.overview_period(public.doc_scope, integer),
  public.overview_per_day(public.doc_scope, integer),
  public.overview_reasons(public.doc_scope)
to authenticated, service_role;
