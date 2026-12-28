-- Doc Desk, stage 3: correct, approve, reject, return. Only the server calls these; each one checks the person once more.

-- Common start of every action. Null means "go on", otherwise it is the answer.
create function public.review_gate(p_id uuid, p_version integer, p_request uuid, p_actor uuid, p_wanted public.doc_status[])
returns text
language plpgsql set search_path = '' as $$
declare
  d public.documents;
  v_role public.user_role;
begin
  select role into v_role from public.profiles where user_id = p_actor;
  if v_role is distinct from 'owner'::public.user_role then
    raise exception 'Only the owner can do this' using errcode = '42501';
  end if;
  -- The same lock as finish_document: nothing else changes suppliers and results meanwhile.
  perform pg_advisory_xact_lock(hashtext('docdesk-finish'));
  if exists (select 1 from public.review_actions r where r.request_id = p_request and r.document_id = p_id) then return 'done'; end if;
  select * into d from public.documents where id = p_id for update;
  if not found or d.scope = 'sample' then return 'refused'; end if;
  if d.status <> all (p_wanted) then return 'decided'; end if;
  if d.version <> p_version then return 'stale'; end if;
  return null;
end $$;

create function public.facts_for(p_id uuid, i jsonb) returns jsonb
language sql stable set search_path = '' as $$
  select public.invoice_facts(p_id, i ->> 'supplier_name', i ->> 'supplier_tax_id', i ->> 'invoice_number',
    (i ->> 'issue_date')::date, (i ->> 'total')::numeric, i ->> 'currency')
$$;

-- Writes the results of the checks. Tells whether anything is different now.
create function public.store_checks(p_id uuid, p_result jsonb, p_facts jsonb) returns boolean
language plpgsql set search_path = '' as $$
declare
  v_reason public.check_code := (p_result ->> 'primary_reason')::public.check_code;
  v_supplier uuid := (p_facts -> 'supplier' ->> 'id')::uuid;
  v_changed integer;
  v_doc integer;
begin
  insert into public.checks as c (document_id, code, result, message, related_document_id)
    select p_id, (x ->> 'code')::public.check_code, (x ->> 'result')::public.check_result, x ->> 'message', (x ->> 'related_id')::uuid
    from jsonb_array_elements(p_result -> 'checks') x
    on conflict (document_id, code) do update
      set result = excluded.result, message = excluded.message, related_document_id = excluded.related_document_id
      where (c.result, c.message, c.related_document_id) is distinct from (excluded.result, excluded.message, excluded.related_document_id);
  get diagnostics v_changed = row_count;
  update public.documents set primary_reason = v_reason, supplier_id = v_supplier
    where id = p_id and (primary_reason, supplier_id) is distinct from (v_reason, v_supplier);
  get diagnostics v_doc = row_count;
  return v_changed + v_doc > 0;
end $$;

-- Saves corrections together with the checks that were run on them.
create function public.save_correction(
  p_id uuid, p_version integer, p_request uuid, p_actor uuid, p_invoice jsonb, p_edits jsonb, p_result jsonb, p_facts jsonb
) returns text
language plpgsql set search_path = '' as $$
declare
  i jsonb := p_invoice;
  v_gate text := public.review_gate(p_id, p_version, p_request, p_actor, array['needs_review']::public.doc_status[]);
begin
  if v_gate is not null then return v_gate; end if;
  if public.facts_for(p_id, i) is distinct from p_facts then return 'changed'; end if;

  -- Before the first correction the current values are exactly what the AI had read.
  insert into public.invoices (document_id, ai_values) values (p_id, coalesce(i -> 'ai_values', '{"lines": []}'::jsonb)) on conflict (document_id) do nothing;
  update public.invoices v set ai_values = jsonb_build_object(
      'supplier', v.supplier_name, 'tax_id', v.supplier_tax_id, 'invoice_number', v.invoice_number, 'issue_date', v.issue_date,
      'due_date', v.due_date, 'currency', v.currency, 'subtotal', v.subtotal, 'tax', v.tax, 'total', v.total, 'bank_account', v.bank_account,
      'lines', coalesce((select jsonb_agg(jsonb_build_object('description', l.description, 'quantity', l.quantity,
          'unit_price', l.unit_price, 'amount', l.amount) order by l.position)
        from public.line_items l where l.document_id = p_id), '[]'::jsonb),
      'quote_check', (select c.result from public.checks c where c.document_id = p_id and c.code = 'quote_not_found'))
    where v.document_id = p_id and v.ai_values is null;

  update public.invoices set
      supplier_name = i ->> 'supplier_name', supplier_tax_id = i ->> 'supplier_tax_id', invoice_number = i ->> 'invoice_number',
      issue_date = (i ->> 'issue_date')::date, due_date = (i ->> 'due_date')::date, currency = i ->> 'currency',
      subtotal = (i ->> 'subtotal')::numeric, tax = (i ->> 'tax')::numeric, total = (i ->> 'total')::numeric, bank_account = i ->> 'bank_account',
      quotes = coalesce(i -> 'quotes', quotes)
    where document_id = p_id;
  delete from public.line_items where document_id = p_id;
  insert into public.line_items (document_id, position, description, quantity, unit_price, amount)
    select p_id, l.n, l.v ->> 'description', (l.v ->> 'quantity')::numeric, (l.v ->> 'unit_price')::numeric, (l.v ->> 'amount')::numeric
    from jsonb_array_elements(coalesce(i -> 'lines', '[]'::jsonb)) with ordinality as l (v, n);

  insert into public.field_edits (document_id, field, line, old_value, new_value, actor_id, actor_label)
    select p_id, e ->> 'field', (e ->> 'line')::integer, e ->> 'old', e ->> 'new', p_actor, 'User'
    from jsonb_array_elements(p_edits) with ordinality as x (e, n) order by n;
  perform public.store_checks(p_id, p_result, p_facts);
  update public.documents set version = version + 1 where id = p_id;
  insert into public.review_actions (request_id, document_id, action) values (p_request, p_id, 'edit');
  return 'done';
end $$;

-- The same checks again on fresh facts, for example after another invoice of this supplier was approved.
create function public.refresh_checks(p_id uuid, p_version integer, p_invoice jsonb, p_result jsonb, p_facts jsonb) returns text
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('docdesk-finish'));
  perform 1 from public.documents where id = p_id and version = p_version and status = 'needs_review' and scope <> 'sample' for update;
  if not found then return 'stale'; end if;
  if public.facts_for(p_id, p_invoice) is distinct from p_facts then return 'changed'; end if;
  if not public.store_checks(p_id, p_result, p_facts) then return 'same'; end if;
  update public.documents set version = version + 1 where id = p_id;
  return 'done';
end $$;

create function public.approve_document(
  p_id uuid, p_version integer, p_request uuid, p_actor uuid, p_invoice jsonb, p_facts jsonb,
  p_bank_confirmed boolean, p_bank_hash text, p_bank_last4 text
) returns text
language plpgsql set search_path = '' as $$
declare
  v_gate text := public.review_gate(p_id, p_version, p_request, p_actor, array['needs_review']::public.doc_status[]);
  d public.documents;
  v public.invoices;
  v_supplier uuid;
  v_failed jsonb;
  v_bank boolean;
begin
  if v_gate is not null then return v_gate; end if;
  select * into v from public.invoices where document_id = p_id;
  if not found or public.plain_name(v.supplier_name) is null or public.plain_name(v.invoice_number) is null
     or v.issue_date is null or v.currency is null or v.total is null then return 'missing'; end if;
  if public.facts_for(p_id, p_invoice) is distinct from p_facts then return 'changed'; end if;
  select coalesce(jsonb_agg(code order by code) filter (where result = 'fail'), '[]'::jsonb),
         coalesce(bool_or(code = 'bank_changed' and result = 'fail'), false)
    into v_failed, v_bank from public.checks where document_id = p_id;
  if v_bank and not coalesce(p_bank_confirmed, false) then return 'confirm_bank'; end if;

  -- Only here does a new supplier or a new account become known.
  select * into d from public.documents where id = p_id;
  v_supplier := (p_facts -> 'supplier' ->> 'id')::uuid;
  if v_supplier is null then
    insert into public.suppliers (scope, name, tax_id, added_by_document)
      values (d.scope, trim(v.supplier_name), v.supplier_tax_id, p_id) returning id into v_supplier;
  end if;
  if p_bank_hash is not null then
    insert into public.supplier_accounts (supplier_id, bank_hash, bank_last4, added_by_document)
      values (v_supplier, p_bank_hash, p_bank_last4, p_id) on conflict (supplier_id, bank_hash) do nothing;
  end if;

  perform set_config('app.event_actor', 'User', true), set_config('app.event_actor_id', p_actor::text, true),
    set_config('app.event_details', jsonb_build_object('failed', v_failed, 'bank_confirmed', v_bank)::text, true);
  update public.documents set status = 'approved', decided_at = now(), decided_by = p_actor, supplier_id = v_supplier, version = version + 1
    where id = p_id;
  perform set_config('app.event_actor', '', true), set_config('app.event_actor_id', '', true), set_config('app.event_details', '', true);
  insert into public.review_actions (request_id, document_id, action) values (p_request, p_id, 'approve');
  return 'done';
end $$;

create function public.reject_document(p_id uuid, p_version integer, p_request uuid, p_actor uuid, p_reason text) returns text
language plpgsql set search_path = '' as $$
declare
  v_gate text := public.review_gate(p_id, p_version, p_request, p_actor, array['needs_review']::public.doc_status[]);
begin
  if v_gate is not null then return v_gate; end if;
  if trim(coalesce(p_reason, '')) = '' then return 'missing'; end if;
  perform set_config('app.event_actor', 'User', true), set_config('app.event_actor_id', p_actor::text, true),
    set_config('app.event_message', trim(p_reason), true);
  update public.documents set status = 'rejected', decided_at = now(), decided_by = p_actor, reject_reason = trim(p_reason), version = version + 1
    where id = p_id;
  perform set_config('app.event_actor', '', true), set_config('app.event_actor_id', '', true), set_config('app.event_message', '', true);
  insert into public.review_actions (request_id, document_id, action) values (p_request, p_id, 'reject');
  return 'done';
end $$;

-- Takes a decision back. What became known only through this approval is forgotten again,
-- unless a person approved another invoice with the same supplier or account: then that approval vouches for it.
create function public.reopen_document(p_id uuid, p_version integer, p_request uuid, p_actor uuid) returns text
language plpgsql set search_path = '' as $$
declare
  v_gate text := public.review_gate(p_id, p_version, p_request, p_actor, array['approved', 'rejected', 'auto_approved']::public.doc_status[]);
  d public.documents;
  s public.suppliers;
  a public.supplier_accounts;
  v_bank text;
  w record;
  v_passed uuid[] := '{}';
  v_forgotten text[] := '{}';
begin
  if v_gate is not null then return v_gate; end if;
  select * into d from public.documents where id = p_id;
  select public.plain_code(bank_account) into v_bank from public.invoices where document_id = p_id;

  if d.status = 'approved' then
    select * into a from public.supplier_accounts where added_by_document = p_id;
    if found then
      select x.id, x.decided_at into w from public.documents x join public.invoices i on i.document_id = x.id
        where x.supplier_id = a.supplier_id and x.id <> p_id and x.status = 'approved' and public.plain_code(i.bank_account) = v_bank
        order by x.decided_at, x.id limit 1;
      v_passed := v_passed || array(select x.id from public.documents x join public.invoices i on i.document_id = x.id
        where x.supplier_id = a.supplier_id and x.status = 'auto_approved' and x.decided_at >= d.decided_at
          and x.decided_at < coalesce(w.decided_at, 'infinity') and public.plain_code(i.bank_account) = v_bank);
      if w.id is not null then
        update public.supplier_accounts set added_by_document = w.id where id = a.id;
      else
        delete from public.supplier_accounts where id = a.id;
        v_forgotten := v_forgotten || 'account'::text;
      end if;
    end if;

    select * into s from public.suppliers where added_by_document = p_id;
    if found then
      select x.id, x.decided_at into w from public.documents x
        where x.supplier_id = s.id and x.id <> p_id and x.status = 'approved' order by x.decided_at, x.id limit 1;
      v_passed := v_passed || array(select x.id from public.documents x
        where x.supplier_id = s.id and x.status = 'auto_approved' and x.decided_at >= d.decided_at and x.decided_at < coalesce(w.decided_at, 'infinity'));
      if w.id is not null then
        update public.suppliers set added_by_document = w.id where id = s.id;
      else
        update public.documents set supplier_id = null where supplier_id = s.id;
        delete from public.suppliers where id = s.id;
        v_forgotten := v_forgotten || 'supplier'::text;
      end if;
    end if;
  end if;

  perform set_config('app.event_actor', 'User', true), set_config('app.event_actor_id', p_actor::text, true),
    set_config('app.event_details', jsonb_build_object('forgotten', to_jsonb(v_forgotten),
      'passed', to_jsonb(array(select distinct unnest(v_passed))))::text, true);
  update public.documents set status = 'needs_review', decided_at = null, decided_by = null, reject_reason = null, version = version + 1
    where id = p_id;
  perform set_config('app.event_actor', '', true), set_config('app.event_actor_id', '', true), set_config('app.event_details', '', true);
  insert into public.review_actions (request_id, document_id, action) values (p_request, p_id, 'reopen');
  return 'done';
end $$;

-- Waiting invoices whose checks may read differently after a decision about this one.
create function public.waiting_relatives(p_id uuid) returns setof uuid
language sql stable set search_path = '' as $$
  select o.id from public.documents d
    left join public.invoices i on i.document_id = d.id
    join public.documents o on o.scope = d.scope and o.status = 'needs_review' and o.id <> d.id
    left join public.invoices v on v.document_id = o.id
  where d.id = p_id and d.scope <> 'sample'
    and (o.supplier_id = d.supplier_id or public.plain_code(v.supplier_tax_id) = public.plain_code(i.supplier_tax_id)
      or public.plain_name(v.supplier_name) = public.plain_name(i.supplier_name))
  order by o.received_at, o.id limit 100
$$;

-- One line of the CSV file per approved invoice. Runs with the rights of the person, like the Queue itself.
create function public.export_documents(
  p_scope public.doc_scope, p_statuses public.doc_status[], p_search text default null, p_reason public.check_code default null,
  p_days integer default null, p_day date default null, p_decided_only boolean default false
) returns table (
  id uuid, supplier text, tax_id text, invoice_number text, issue_date date, due_date date, currency text,
  subtotal numeric, tax numeric, total numeric, bank_last4 text, status public.doc_status,
  failed_checks public.check_code[], corrected text[], received_at timestamptz, decided_at timestamptz, file_name text
)
language sql stable set search_path = '' as $$
  select r.id, r.supplier_name, coalesce(i.supplier_tax_id, s.tax_id), r.invoice_number, r.issue_date, i.due_date, r.currency,
    i.subtotal, i.tax, r.total,
    right(nullif(upper(regexp_replace(coalesce(i.bank_account, ''), '[^0-9A-Za-z]', '', 'g')), ''), 4), r.status,
    array(select c.code from public.checks c where c.document_id = r.id and c.result = 'fail' order by c.code),
    array(select e.field from public.field_edits e where e.document_id = r.id group by e.field order by min(e.id)),
    r.received_at, r.decided_at, r.file_name
  from public.queue_documents(p_scope, p_search, p_reason, p_days, p_day, p_decided_only) r
    join public.documents d on d.id = r.id
    left join public.suppliers s on s.id = d.supplier_id
    left join public.invoices i on i.document_id = r.id
  where r.status = any (p_statuses) and r.status in ('approved', 'auto_approved')
$$;

revoke all on function
  public.review_gate(uuid, integer, uuid, uuid, public.doc_status[]), public.facts_for(uuid, jsonb), public.store_checks(uuid, jsonb, jsonb),
  public.save_correction(uuid, integer, uuid, uuid, jsonb, jsonb, jsonb, jsonb), public.refresh_checks(uuid, integer, jsonb, jsonb, jsonb),
  public.approve_document(uuid, integer, uuid, uuid, jsonb, jsonb, boolean, text, text),
  public.reject_document(uuid, integer, uuid, uuid, text), public.reopen_document(uuid, integer, uuid, uuid), public.waiting_relatives(uuid),
  public.export_documents(public.doc_scope, public.doc_status[], text, public.check_code, integer, date, boolean)
from public, anon, authenticated;
grant execute on function
  public.review_gate(uuid, integer, uuid, uuid, public.doc_status[]), public.facts_for(uuid, jsonb), public.store_checks(uuid, jsonb, jsonb),
  public.save_correction(uuid, integer, uuid, uuid, jsonb, jsonb, jsonb, jsonb), public.refresh_checks(uuid, integer, jsonb, jsonb, jsonb),
  public.approve_document(uuid, integer, uuid, uuid, jsonb, jsonb, boolean, text, text),
  public.reject_document(uuid, integer, uuid, uuid, text), public.reopen_document(uuid, integer, uuid, uuid), public.waiting_relatives(uuid)
to service_role;
grant execute on function public.export_documents(public.doc_scope, public.doc_status[], text, public.check_code, integer, date, boolean)
  to authenticated;
