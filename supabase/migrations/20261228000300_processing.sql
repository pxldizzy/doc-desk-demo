-- Doc Desk, stage 2: how a document moves from "received" to a result.
-- Only the server may call these, except retry_document and ai_usage, which check for the owner themselves.

-- Takes one document for work. A second worker gets nothing: the row is locked and then already taken.
-- A document stuck in "extracting" for 10 minutes means its worker died, so it is taken again, 3 times at most.
create function public.claim_document(p_scope public.doc_scope, p_id uuid default null)
returns table (id uuid, claim_id uuid, attempt integer, file_path text, file_name text, file_hash text, mime_type text)
language plpgsql set search_path = '' as $$
declare
  d public.documents;
begin
  loop
    select x.* into d from public.documents x
    where x.scope = p_scope and x.scope <> 'sample' and x.file_path is not null
      and (p_id is null or x.id = p_id)
      and ((x.status = 'received' and (x.next_attempt_at is null or x.next_attempt_at <= now()))
        or (x.status = 'extracting' and x.claimed_at < now() - interval '10 minutes'))
    order by x.received_at, x.id
    limit 1 for update skip locked;
    if not found then return; end if;

    if d.status = 'extracting' and d.attempts >= 3 then
      perform set_config('app.event_message', 'Reading stopped 3 times without an answer', true);
      update public.documents x set status = 'failed', failed_at = now(), claim_id = null, claimed_at = null
        where x.id = d.id;
      perform set_config('app.event_message', '', true);
      continue;
    end if;
    if d.status = 'extracting' then
      perform set_config('app.event_message', 'Reading was interrupted, starting again', true);
      update public.documents x set status = 'received' where x.id = d.id;
      perform set_config('app.event_message', '', true);
    end if;
    update public.documents x
      set status = 'extracting', attempts = x.attempts + 1, claim_id = gen_random_uuid(), claimed_at = now(),
          next_attempt_at = null, wait_reason = null
      where x.id = d.id returning x.* into d;
    return query select d.id, d.claim_id, d.attempts, d.file_path, d.file_name, d.file_hash, d.mime_type;
    return;
  end loop;
end $$;

-- Asks for permission to call the AI once. Gives a request id, or the time to wait for.
-- Google counts its day in Pacific time, so the site does the same.
create function public.reserve_ai_call(
  p_id uuid, p_claim uuid, p_model text, p_minute_limit integer default null, p_daily_limit integer default null
) returns table (request_id uuid, wait_until timestamptz, wait_reason text)
language plpgsql set search_path = '' as $$
declare
  v_scope public.doc_scope;
  v_day timestamptz := date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles';
  v_next_day timestamptz := (date_trunc('day', now() at time zone 'America/Los_Angeles') + interval '1 day') at time zone 'America/Los_Angeles';
  v_minute_limit integer;
  v_daily_limit integer;
  v_today bigint;
  v_minute bigint;
  v_oldest timestamptz;
  v_request uuid;
begin
  perform pg_advisory_xact_lock(hashtext('docdesk-ai-limit'));
  select d.scope into v_scope from public.documents d
    where d.id = p_id and d.claim_id = p_claim and d.status = 'extracting';
  if not found then raise exception 'This document is no longer taken by this worker' using errcode = 'P0002'; end if;
  select coalesce(p_minute_limit, s.ai_minute_limit), coalesce(p_daily_limit, s.ai_daily_limit)
    into v_minute_limit, v_daily_limit from public.app_settings s;

  -- Tests have a count of their own; everything else shares one limit for the whole site.
  select count(*), count(*) filter (where e.created_at > now() - interval '1 minute'),
         min(e.created_at) filter (where e.created_at > now() - interval '1 minute')
    into v_today, v_minute, v_oldest
    from public.extractions e
    where e.created_at >= least(v_day, now() - interval '1 minute')
      and (e.scope::text = 'test') = (v_scope::text = 'test')
      and (e.created_at >= v_day or e.created_at > now() - interval '1 minute');
  if v_today >= v_daily_limit then
    return query select null::uuid, v_next_day, 'The daily limit of AI reads is used up'::text;
  elsif v_minute >= v_minute_limit then
    return query select null::uuid, coalesce(v_oldest, now()) + interval '1 minute', 'Too many documents at once'::text;
  else
    insert into public.extractions (document_id, scope, model) values (p_id, v_scope, p_model) returning extractions.id into v_request;
    return query select v_request, null::timestamptz, null::text;
  end if;
end $$;

-- Puts a document back to wait. A pause that is nobody's fault (a limit) does not use up an attempt.
create function public.release_document(
  p_id uuid, p_claim uuid, p_until timestamptz, p_reason text, p_counts boolean
) returns public.doc_status
language plpgsql set search_path = '' as $$
declare
  d public.documents;
begin
  select x.* into d from public.documents x
    where x.id = p_id and x.claim_id = p_claim and x.status = 'extracting' for update;
  if not found then return null; end if;
  perform set_config('app.event_message', p_reason, true);
  if p_counts and d.attempts >= 3 then
    update public.documents x set status = 'failed', failed_at = now(), claim_id = null, claimed_at = null
      where x.id = p_id returning x.* into d;
  else
    update public.documents x
      set status = 'received', next_attempt_at = p_until, wait_reason = p_reason, claim_id = null, claimed_at = null,
          attempts = case when p_counts then x.attempts else greatest(x.attempts - 1, 0) end
      where x.id = p_id returning x.* into d;
  end if;
  perform set_config('app.event_message', '', true);
  return d.status;
end $$;

create function public.fail_document(p_id uuid, p_claim uuid, p_message text) returns boolean
language plpgsql set search_path = '' as $$
declare
  v_rows integer;
begin
  perform set_config('app.event_message', p_message, true);
  update public.documents x set status = 'failed', failed_at = now(), claim_id = null, claimed_at = null
    where x.id = p_id and x.claim_id = p_claim and x.status = 'extracting';
  get diagnostics v_rows = row_count;
  perform set_config('app.event_message', '', true);
  return v_rows > 0;
end $$;

-- What the database already knows about this supplier and this invoice. Never looks outside the document's own scope.
create function public.invoice_facts(
  p_id uuid, p_supplier text, p_tax_id text, p_number text, p_issue_date date, p_total numeric, p_currency text
) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  me public.documents;
  v_tax text := nullif(upper(regexp_replace(coalesce(p_tax_id, ''), '[^0-9A-Za-z]', '', 'g')), '');
  v_name text := nullif(lower(regexp_replace(trim(coalesce(p_supplier, '')), '\s+', ' ', 'g')), '');
  v_number text := nullif(upper(regexp_replace(coalesce(p_number, ''), '\s', '', 'g')), '');
  v_supplier jsonb;
  v_file uuid;
  v_same_number uuid;
  v_similar jsonb;
begin
  select * into me from public.documents where id = p_id;
  -- By tax number when there is one; by name only when the invoice shows no tax number.
  select jsonb_build_object('id', s.id, 'name', s.name, 'bank_hash', s.bank_hash, 'bank_last4', s.bank_last4) into v_supplier
    from public.suppliers s
    where s.scope = me.scope
      and case when v_tax is not null then upper(regexp_replace(coalesce(s.tax_id, ''), '[^0-9A-Za-z]', '', 'g')) = v_tax
               else lower(s.name) = v_name end
    order by s.created_at limit 1;

  select d.id into v_file from public.documents d
    where d.scope = me.scope and d.id <> me.id and d.file_hash = me.file_hash and d.status <> 'failed'
      and (d.received_at, d.id) < (me.received_at, me.id)
    order by d.received_at, d.id limit 1;

  with others as (
    select d.id, d.received_at, i.invoice_number, i.issue_date, i.total, i.currency
    from public.documents d join public.invoices i on i.document_id = d.id
    where d.scope = me.scope and d.id <> me.id and d.status not in ('failed', 'received', 'extracting')
      and (d.supplier_id = (v_supplier ->> 'id')::uuid
        or upper(regexp_replace(coalesce(i.supplier_tax_id, ''), '[^0-9A-Za-z]', '', 'g')) = v_tax
        or lower(regexp_replace(trim(coalesce(i.supplier_name, '')), '\s+', ' ', 'g')) = v_name)
  )
  select
    (select o.id from others o where v_number is not null
       and upper(regexp_replace(coalesce(o.invoice_number, ''), '\s', '', 'g')) = v_number
       order by o.received_at, o.id limit 1),
    (select jsonb_build_object('id', o.id, 'number', o.invoice_number) from others o
       where o.issue_date = p_issue_date and o.total = p_total and o.currency = p_currency
         and upper(regexp_replace(coalesce(o.invoice_number, ''), '\s', '', 'g')) is distinct from v_number
       order by o.received_at, o.id limit 1)
    into v_same_number, v_similar;
  return jsonb_build_object('supplier', v_supplier, 'same_file', v_file, 'same_number', v_same_number, 'similar', v_similar);
end $$;

-- Writes the whole result in one step. If another document changed the facts while the checks ran,
-- nothing is written and the answer is "changed": the checks run again on fresh facts.
create function public.finish_document(p_id uuid, p_claim uuid, p_result jsonb, p_facts jsonb) returns text
language plpgsql set search_path = '' as $$
declare
  i jsonb := p_result -> 'invoice';
  v_reason public.check_code := (p_result ->> 'primary_reason')::public.check_code;
begin
  perform pg_advisory_xact_lock(hashtext('docdesk-finish'));
  perform 1 from public.documents where id = p_id and claim_id = p_claim and status = 'extracting' for update;
  if not found then return 'lost'; end if;
  if public.invoice_facts(p_id, i ->> 'supplier_name', i ->> 'supplier_tax_id', i ->> 'invoice_number',
       (i ->> 'issue_date')::date, (i ->> 'total')::numeric, i ->> 'currency') is distinct from p_facts then
    return 'changed';
  end if;

  if jsonb_typeof(i) = 'object' then
    insert into public.invoices (document_id, invoice_number, issue_date, due_date, currency, subtotal, tax, total,
      bank_account, supplier_name, supplier_tax_id, quotes)
    values (p_id, i ->> 'invoice_number', (i ->> 'issue_date')::date, (i ->> 'due_date')::date, i ->> 'currency',
      (i ->> 'subtotal')::numeric, (i ->> 'tax')::numeric, (i ->> 'total')::numeric, i ->> 'bank_account',
      i ->> 'supplier_name', i ->> 'supplier_tax_id', coalesce(i -> 'quotes', '{}'::jsonb));
    insert into public.line_items (document_id, position, description, quantity, unit_price, amount)
    select p_id, l.n, l.v ->> 'description', (l.v ->> 'quantity')::numeric, (l.v ->> 'unit_price')::numeric, (l.v ->> 'amount')::numeric
    from jsonb_array_elements(coalesce(i -> 'lines', '[]'::jsonb)) with ordinality as l (v, n);
  end if;
  insert into public.checks (document_id, code, result, message, related_document_id)
  select p_id, (c ->> 'code')::public.check_code, (c ->> 'result')::public.check_result, c ->> 'message', (c ->> 'related_id')::uuid
  from jsonb_array_elements(p_result -> 'checks') c;

  perform set_config('app.event_message',
    coalesce((select c ->> 'message' from jsonb_array_elements(p_result -> 'checks') c where c ->> 'code' = v_reason::text), 'All checks passed'), true);
  update public.documents set
    status = case when v_reason is null then 'auto_approved' else 'needs_review' end::public.doc_status,
    primary_reason = v_reason, decided_at = case when v_reason is null then now() end,
    supplier_id = (p_facts -> 'supplier' ->> 'id')::uuid, claim_id = null, claimed_at = null
  where id = p_id;
  perform set_config('app.event_message', '', true);
  return 'done';
end $$;

-- The Try again button. Works with the rights of the person who pressed it, so the role is checked here.
create function public.retry_document(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select private.my_role()) is distinct from 'owner'::public.user_role then
    raise exception 'Only the owner can do this' using errcode = '42501';
  end if;
  update public.documents
    set status = 'received', failed_at = null, attempts = 0, next_attempt_at = null, wait_reason = null
    where id = p_id and status = 'failed' and scope <> 'sample' and file_path is not null;
  return found;
end $$;

-- How much of today's AI limit is used. Counted from the requests themselves.
create function public.ai_usage(p_scope public.doc_scope) returns table (used bigint, daily_limit integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select private.my_role()) is distinct from 'owner'::public.user_role then
    raise exception 'Only the owner can see this' using errcode = '42501';
  end if;
  return query select
    (select count(*) from public.extractions e
      where e.created_at >= date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'
        and (e.scope::text = 'test') = (p_scope::text = 'test')),
    (select s.ai_daily_limit from public.app_settings s);
end $$;

revoke all on function
  public.claim_document(public.doc_scope, uuid),
  public.reserve_ai_call(uuid, uuid, text, integer, integer),
  public.release_document(uuid, uuid, timestamptz, text, boolean),
  public.fail_document(uuid, uuid, text),
  public.invoice_facts(uuid, text, text, text, date, numeric, text),
  public.finish_document(uuid, uuid, jsonb, jsonb),
  public.retry_document(uuid),
  public.ai_usage(public.doc_scope)
from public, anon, authenticated;
grant execute on function
  public.claim_document(public.doc_scope, uuid),
  public.reserve_ai_call(uuid, uuid, text, integer, integer),
  public.release_document(uuid, uuid, timestamptz, text, boolean),
  public.fail_document(uuid, uuid, text),
  public.invoice_facts(uuid, text, text, text, date, numeric, text),
  public.finish_document(uuid, uuid, jsonb, jsonb)
to service_role;
grant execute on function public.retry_document(uuid), public.ai_usage(public.doc_scope) to authenticated;
