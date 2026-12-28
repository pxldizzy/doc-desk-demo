-- Doc Desk, stage 4: how well the reading works, measured on fictional invoices whose right answers are known in advance.

create table public.benchmark_runs (
  id uuid primary key default gen_random_uuid(),
  part text not null unique check (part in ('final', 'placeholder')), -- placeholder: made-up answers for automated tests
  model text not null,
  fingerprint text not null, -- of the request to the AI: another request needs another measurement
  measured_on date not null,
  checked_as_of date not null -- the "today" of the date checks
);
create table public.benchmark_results (
  run_id uuid not null references public.benchmark_runs (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  position integer not null,
  kind text not null check (kind in ('clean', 'layout', 'scan', 'trap')),
  trap text,
  new_supplier boolean not null default false,
  expected_reason public.check_code, -- why this document has to stop; null when it should pass
  reason_found boolean not null,     -- that very check failed
  answered boolean not null,         -- false when the AI gave no usable answer
  primary key (run_id, document_id),
  constraint trap_has_name check ((kind = 'trap') = (trap is not null))
);
-- One row per value with a known answer. "lines" stands for the whole item table.
create table public.benchmark_fields (
  run_id uuid not null,
  document_id uuid not null,
  field text not null check (field in ('is_invoice', 'supplier', 'tax_id', 'invoice_number', 'issue_date', 'due_date', 'currency',
    'subtotal', 'tax', 'total', 'bank_account', 'lines')),
  expected text,
  found text,
  correct boolean not null,
  primary key (run_id, document_id, field),
  foreign key (run_id, document_id) references public.benchmark_results (run_id, document_id) on delete cascade
);
-- Ten invoices by hand and through Doc Desk, timed by one person.
create table public.benchmark_times (
  invoice integer not null check (invoice > 0),
  method text not null check (method in ('hand', 'doc_desk')),
  seconds integer not null check (seconds > 0),
  mistakes integer check (mistakes >= 0),
  primary key (invoice, method)
);

alter table public.benchmark_runs enable row level security;
alter table public.benchmark_results enable row level security;
alter table public.benchmark_fields enable row level security;
alter table public.benchmark_times enable row level security;
create policy "known users" on public.benchmark_runs for select to authenticated using ((select private.my_role()) is not null);
create policy "known users" on public.benchmark_results for select to authenticated using ((select private.my_role()) is not null);
create policy "known users" on public.benchmark_fields for select to authenticated using ((select private.my_role()) is not null);
create policy "known users" on public.benchmark_times for select to authenticated using ((select private.my_role()) is not null);
revoke all on public.benchmark_runs, public.benchmark_results, public.benchmark_fields, public.benchmark_times from anon, authenticated;
grant select on public.benchmark_runs, public.benchmark_results, public.benchmark_fields, public.benchmark_times to authenticated;
grant select, insert, update, delete on public.benchmark_runs, public.benchmark_results, public.benchmark_fields, public.benchmark_times to service_role;

-- One row per measured document, with everything the Quality screen counts.
create view public.benchmark_documents with (security_invoker = true) as
select r.run_id, r.document_id, r.position, r.kind, r.trap, r.new_supplier, r.expected_reason, r.reason_found, r.answered,
  b.part, d.file_name, d.status, d.primary_reason,
  f.wrong, f.wrong = 0 as fully_right,
  d.status = 'auto_approved' as passed,
  -- Approved by the system although something is wrong with the values or with the invoice itself.
  d.status = 'auto_approved' and (f.wrong > 0 or r.expected_reason is not null) as missed,
  -- Nothing is wrong with this invoice, so stopping it only costs a person time.
  r.expected_reason is null as should_pass
from public.benchmark_results r
  join public.benchmark_runs b on b.id = r.run_id
  join public.documents d on d.id = r.document_id
  cross join lateral (select count(*) filter (where not x.correct) as wrong from public.benchmark_fields x
    where x.run_id = r.run_id and x.document_id = r.document_id) f;

create function public.quality_summary(p_part text) returns table (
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
  where b.part = p_part group by b.id
$$;
create function public.quality_fields(p_part text) returns table (field text, correct bigint, total bigint)
language sql stable set search_path = '' as $$
  select f.field, count(*) filter (where f.correct), count(*)
  from public.benchmark_fields f join public.benchmark_runs b on b.id = f.run_id
  where b.part = p_part and f.field <> 'is_invoice' group by f.field
$$;
create function public.quality_mistakes(p_part text) returns table (
  document_id uuid, "position" integer, file_name text, kind text, field text, expected text, found text, passed boolean
)
language sql stable set search_path = '' as $$
  select d.document_id, d.position, d.file_name, d.kind, f.field, f.expected, f.found, d.passed
  from public.benchmark_documents d join public.benchmark_fields f on f.run_id = d.run_id and f.document_id = d.document_id
  where d.part = p_part and not f.correct order by d.position, f.field
$$;
create function public.quality_times() returns table (method text, invoices bigint, median_seconds double precision, mistakes bigint)
language sql stable set search_path = '' as $$
  select t.method, count(*), percentile_cont(0.5) within group (order by t.seconds), sum(t.mistakes)
  from public.benchmark_times t group by t.method
$$;

revoke all on public.benchmark_documents from anon, authenticated;
grant select on public.benchmark_documents to authenticated, service_role;
revoke all on function public.quality_summary(text), public.quality_fields(text), public.quality_mistakes(text), public.quality_times() from public, anon, authenticated;
grant execute on function public.quality_summary(text), public.quality_fields(text), public.quality_mistakes(text), public.quality_times() to authenticated, service_role;
