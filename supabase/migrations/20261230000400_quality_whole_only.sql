-- The Quality screen shows a measurement only as a whole: all 20 documents of the final set, each with its compared values.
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
  where b.part = p_part group by b.id
  having (b.part <> 'final' or count(*) = 20)
    and count(*) = (select count(distinct f.document_id) from public.benchmark_fields f where f.run_id = b.id)
$$;
