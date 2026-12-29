-- A measurement can be repeated on new documents. Earlier ones stay; the Quality screen counts the latest one.
alter table public.benchmark_runs add column round integer not null default 1 check (round > 0);
alter table public.benchmark_runs drop constraint benchmark_runs_part_key;
alter table public.benchmark_runs add constraint benchmark_runs_part_round_key unique (part, round);

create or replace view public.benchmark_documents with (security_invoker = true) as
select r.run_id, r.document_id, r.position, r.kind, r.trap, r.new_supplier, r.expected_reason, r.reason_found, r.answered,
  b.part, d.file_name, d.status, d.primary_reason,
  f.wrong, f.wrong = 0 as fully_right,
  d.status = 'auto_approved' as passed,
  d.status = 'auto_approved' and (f.wrong > 0 or r.expected_reason is not null) as missed,
  r.expected_reason is null as should_pass,
  b.round, b.round = (select max(x.round) from public.benchmark_runs x where x.part = b.part) as latest
from public.benchmark_results r
  join public.benchmark_runs b on b.id = r.run_id
  join public.documents d on d.id = r.document_id
  cross join lateral (select count(*) filter (where not x.correct) as wrong from public.benchmark_fields x
    where x.run_id = r.run_id and x.document_id = r.document_id) f;

create or replace function public.quality_summary(p_part text) returns table (
  model text, fingerprint text, measured_on date, checked_as_of date, documents bigint,
  fields_right bigint, fields_all bigint, fully_right bigint, passed bigint, missed bigint, should_pass bigint, extra_stops bigint,
  scans bigint, scans_stopped bigint, new_suppliers bigint, new_suppliers_stopped bigint
)
language sql stable set search_path = '' as $$
  select b.model, b.fingerprint, b.measured_on, b.checked_as_of, count(*),
    (select count(*) from public.benchmark_fields f where f.run_id = b.id and f.correct and f.field not in ('is_invoice', 'lines')),
    (select count(*) from public.benchmark_fields f where f.run_id = b.id and f.field not in ('is_invoice', 'lines')),
    count(*) filter (where d.fully_right), count(*) filter (where d.passed), count(*) filter (where d.missed),
    count(*) filter (where d.should_pass), count(*) filter (where d.should_pass and not d.passed),
    count(*) filter (where d.kind = 'scan'), count(*) filter (where d.kind = 'scan' and not d.passed),
    count(*) filter (where d.new_supplier), count(*) filter (where d.new_supplier and not d.passed)
  from public.benchmark_runs b join public.benchmark_documents d on d.run_id = b.id
  where b.part = p_part and d.latest group by b.id
  having (b.part <> 'final' or count(*) = 20)
    and count(*) = (select count(distinct f.document_id) from public.benchmark_fields f where f.run_id = b.id)
$$;
create or replace function public.quality_fields(p_part text) returns table (field text, correct bigint, total bigint)
language sql stable set search_path = '' as $$
  select f.field, count(*) filter (where f.correct), count(*)
  from public.benchmark_fields f join public.benchmark_runs b on b.id = f.run_id
  where b.part = p_part and b.round = (select max(x.round) from public.benchmark_runs x where x.part = p_part)
    and f.field <> 'is_invoice' group by f.field
$$;
create or replace function public.quality_mistakes(p_part text) returns table (
  document_id uuid, "position" integer, file_name text, kind text, field text, expected text, found text, passed boolean
)
language sql stable set search_path = '' as $$
  select d.document_id, d.position, d.file_name, d.kind, f.field, f.expected, f.found, d.passed
  from public.benchmark_documents d join public.benchmark_fields f on f.run_id = d.run_id and f.document_id = d.document_id
  where d.part = p_part and d.latest and not f.correct order by d.position, f.field
$$;
-- What earlier measurements found, so that a repeated one does not hide them.
create function public.quality_history(p_part text) returns table (
  round integer, measured_on date, documents bigint, missed bigint, fields_right bigint, fields_all bigint
)
language sql stable set search_path = '' as $$
  select b.round, b.measured_on, count(*), count(*) filter (where d.missed),
    (select count(*) from public.benchmark_fields f where f.run_id = b.id and f.correct and f.field not in ('is_invoice', 'lines')),
    (select count(*) from public.benchmark_fields f where f.run_id = b.id and f.field not in ('is_invoice', 'lines'))
  from public.benchmark_runs b join public.benchmark_documents d on d.run_id = b.id
  where b.part = p_part and not d.latest group by b.id order by b.round desc
$$;
revoke all on function public.quality_history(text) from public, anon, authenticated;
grant execute on function public.quality_history(text) to authenticated, service_role;
