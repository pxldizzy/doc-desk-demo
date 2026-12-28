-- Doc Desk, stage 4: a visitor opens the demo with one button, works on copies of their own and is forgotten after 24 hours.

-- Who came in through the demo button. Only accounts from this table are ever removed by the cleanup.
create table public.guests (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours'
);
-- One row per opened demo, for the limits. Holds a fingerprint of the address, never the address.
create table public.guest_starts (
  id bigint generated always as identity primary key,
  address_hash text not null,
  created_at timestamptz not null default now()
);
create index guest_starts_created_idx on public.guest_starts (created_at);
alter table public.guests enable row level security;
alter table public.guest_starts enable row level security;
revoke all on public.guests, public.guest_starts from anon, authenticated;
grant select, insert, update, delete on public.guests, public.guest_starts to service_role;

-- Every guest has own copies of the known suppliers: what one of them approves stays unknown to the others.
alter table public.suppliers
  add column guest_id uuid references auth.users (id) on delete cascade,
  add constraint supplier_guest_scope check ((scope = 'guest') = (guest_id is not null)),
  drop constraint suppliers_scope_tax_id_key;
create unique index suppliers_scope_guest_tax_idx on public.suppliers (scope, guest_id, tax_id) nulls not distinct where tax_id is not null;

-- shared_file: a fictional file that comes with the site instead of the storage. recorded_on: the day its AI answer was recorded.
alter table public.documents
  add column shared_file text,
  add column recorded_on date,
  add constraint shared_file_scope check (shared_file is null or (scope in ('guest', 'benchmark', 'test') and file_path is null));
create unique index documents_guest_sample_idx on public.documents (guest_id, shared_file) where guest_id is not null;

-- The database itself refuses to count an AI request for a guest, so the site cannot make one.
alter table public.extractions add constraint ai_only_for_uploads check (scope::text in ('live', 'test'));

-- After 24 hours a guest has no role, and without a role every table shows 0 rows.
create or replace function private.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p
  where p.user_id = (select auth.uid())
    and (p.role = 'owner' or exists (select 1 from public.guests g where g.user_id = p.user_id and g.expires_at > now()))
$$;
drop policy "own profile" on public.profiles;
create policy "own profile" on public.profiles for select to authenticated
  using (user_id = (select auth.uid()) and (select private.my_role()) is not null);
drop policy "owner all, guest sample" on public.suppliers;
create policy "owner all, guest sample and own" on public.suppliers for select to authenticated
  using ((select private.my_role()) = 'owner'
         or ((select private.my_role()) = 'guest' and (scope in ('sample', 'benchmark') or guest_id = (select auth.uid()))));
drop policy "owner all, guest sample and own" on public.documents;
create policy "owner all, guest demo and own" on public.documents for select to authenticated
  using ((select private.my_role()) = 'owner'
         or ((select private.my_role()) = 'guest'
             and (scope in ('sample', 'benchmark') or guest_id = (select auth.uid()))));

-- Takes a place for one more guest before the account is created. Answers 'ok', 'address' or 'site'.
create function public.reserve_guest(p_address_hash text, p_address_limit integer default 5, p_site_limit integer default 100) returns text
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('docdesk-guests'));
  if (select count(*) from public.guest_starts where created_at > now() - interval '24 hours') >= p_site_limit then return 'site'; end if;
  if (select count(*) from public.guest_starts where address_hash = p_address_hash and created_at > now() - interval '1 hour') >= p_address_limit then return 'address'; end if;
  insert into public.guest_starts (address_hash) values (p_address_hash);
  return 'ok';
end $$;

-- Makes a guest of a brand new account. An account that already has a role is never touched.
create function public.open_guest(p_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  insert into public.profiles (user_id, role) values (p_user, 'guest');
  insert into public.guests (user_id) values (p_user);
  insert into public.suppliers (scope, guest_id, name, tax_id, bank_last4, bank_hash)
    select 'guest', p_user, name, tax_id, bank_last4, bank_hash from public.suppliers where scope = 'sample';
end $$;

-- One copy of each demo invoice per guest. Without a claim id in the answer the copy is already finished.
create function public.start_guest_sample(
  p_guest uuid, p_file_name text, p_shared_file text, p_file_hash text, p_mime_type text, p_size integer, p_recorded_on date
) returns table (document_id uuid, claim uuid)
language plpgsql set search_path = '' as $$
declare
  d public.documents;
begin
  if not exists (select 1 from public.guests g where g.user_id = p_guest and g.expires_at > now()) then
    raise exception 'This demo has ended' using errcode = '42501';
  end if;
  insert into public.documents (scope, guest_id, source, file_name, shared_file, file_hash, mime_type, size_bytes, recorded_on)
    values ('guest', p_guest, 'upload', p_file_name, p_shared_file, p_file_hash, p_mime_type, p_size, p_recorded_on)
    on conflict (guest_id, shared_file) where guest_id is not null do nothing;
  select x.* into d from public.documents x where x.guest_id = p_guest and x.shared_file = p_shared_file for update;
  if d.status = 'received' then
    update public.documents x set status = 'extracting' where x.id = d.id returning x.* into d;
  end if;
  if d.status = 'extracting' then
    update public.documents x set claim_id = gen_random_uuid(), claimed_at = now() where x.id = d.id returning x.* into d;
  end if;
  return query select d.id, d.claim_id;
end $$;

-- From here on: the functions of stages 2 and 3, with guests kept apart and the measured documents read-only.
create or replace function public.invoice_facts(
  p_id uuid, p_supplier text, p_tax_id text, p_number text, p_issue_date date, p_total numeric, p_currency text
) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  me public.documents;
  v_tax text := public.plain_code(p_tax_id);
  v_name text := public.plain_name(p_supplier);
  v_number text := nullif(upper(regexp_replace(coalesce(p_number, ''), '\s', '', 'g')), '');
  v_supplier jsonb;
  v_file uuid;
  v_same_number uuid;
  v_similar jsonb;
begin
  select * into me from public.documents where id = p_id;
  -- By tax number when there is one; by name only when the invoice shows no tax number.
  select jsonb_build_object('id', s.id, 'name', s.name, 'bank_hash', s.bank_hash, 'bank_last4', s.bank_last4,
      'accounts', coalesce((select jsonb_agg(jsonb_build_object('hash', a.bank_hash, 'last4', a.bank_last4) order by a.created_at, a.id)
        from public.supplier_accounts a where a.supplier_id = s.id), '[]'::jsonb)) into v_supplier
    from public.suppliers s
    where s.scope = me.scope and s.guest_id is not distinct from me.guest_id
      and case when v_tax is not null then public.plain_code(s.tax_id) = v_tax else lower(s.name) = v_name end
    order by s.created_at limit 1;

  select d.id into v_file from public.documents d
    where d.scope = me.scope and d.guest_id is not distinct from me.guest_id and d.id <> me.id and d.file_hash = me.file_hash and d.status <> 'failed'
      and ((d.received_at, d.id) < (me.received_at, me.id) or d.status in ('approved', 'auto_approved'))
    order by d.received_at, d.id limit 1;

  with others as (
    select d.id, d.received_at, i.invoice_number, i.issue_date, i.total, i.currency
    from public.documents d join public.invoices i on i.document_id = d.id
    where d.scope = me.scope and d.guest_id is not distinct from me.guest_id and d.id <> me.id and d.status not in ('failed', 'received', 'extracting')
      and (me.status <> 'needs_review' or (d.received_at, d.id) < (me.received_at, me.id) or d.status in ('approved', 'auto_approved'))
      and (d.supplier_id = (v_supplier ->> 'id')::uuid
        or public.plain_code(i.supplier_tax_id) = v_tax
        or public.plain_name(i.supplier_name) = v_name)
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

create or replace function public.guard_document_status() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = old.status then
    return new;
  end if;
  if not (
    (old.status = 'received' and new.status = 'extracting')
    or (old.status = 'extracting'
        and new.status in ('needs_review', 'auto_approved', 'failed', 'received'))
    or (old.status = 'needs_review' and new.status in ('approved', 'rejected'))
    or (old.status = 'failed' and new.status = 'received')
    -- Return to review. Sample data and the measured documents are read-only for everyone.
    or (old.status in ('approved', 'rejected', 'auto_approved') and new.status = 'needs_review' and old.scope not in ('sample', 'benchmark'))
  ) then
    raise exception 'Status change % -> % is not allowed', old.status, new.status
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create or replace function public.review_gate(p_id uuid, p_version integer, p_request uuid, p_actor uuid, p_wanted public.doc_status[])
returns text
language plpgsql set search_path = '' as $$
declare
  d public.documents;
  v_role public.user_role;
begin
  select role into v_role from public.profiles where user_id = p_actor;
  -- The owner decides on everything except the documents of guests, a guest only on their own ones and only while the visit lasts.
  if v_role is null or (v_role = 'owner') = exists (select 1 from public.documents x where x.id = p_id and x.guest_id is not null)
     or (v_role = 'guest' and not exists (select 1 from public.documents x join public.guests g on g.user_id = x.guest_id
           where x.id = p_id and x.guest_id = p_actor and g.expires_at > now())) then
    raise exception 'This person cannot decide on this document' using errcode = '42501';
  end if;
  -- The same lock as finish_document: nothing else changes suppliers and results meanwhile.
  perform pg_advisory_xact_lock(hashtext('docdesk-finish'));
  if exists (select 1 from public.review_actions r where r.request_id = p_request and r.document_id = p_id) then return 'done'; end if;
  select * into d from public.documents where id = p_id for update;
  if not found or d.scope in ('sample', 'benchmark') then return 'refused'; end if;
  if d.status <> all (p_wanted) then return 'decided'; end if;
  if d.version <> p_version then return 'stale'; end if;
  return null;
end $$;

create or replace function public.refresh_checks(p_id uuid, p_version integer, p_invoice jsonb, p_result jsonb, p_facts jsonb) returns text
language plpgsql set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('docdesk-finish'));
  perform 1 from public.documents where id = p_id and version = p_version and status = 'needs_review' and scope not in ('sample', 'benchmark') for update;
  if not found then return 'stale'; end if;
  if public.facts_for(p_id, p_invoice) is distinct from p_facts then return 'changed'; end if;
  if not public.store_checks(p_id, p_result, p_facts) then return 'same'; end if;
  update public.documents set version = version + 1 where id = p_id;
  return 'done';
end $$;

create or replace function public.approve_document(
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
    insert into public.suppliers (scope, guest_id, name, tax_id, added_by_document)
      values (d.scope, d.guest_id, trim(v.supplier_name), v.supplier_tax_id, p_id) returning id into v_supplier;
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

create or replace function public.waiting_relatives(p_id uuid) returns setof uuid
language sql stable set search_path = '' as $$
  select o.id from public.documents d
    left join public.invoices i on i.document_id = d.id
    join public.documents o on o.scope = d.scope and o.guest_id is not distinct from d.guest_id and o.status = 'needs_review' and o.id <> d.id
    left join public.invoices v on v.document_id = o.id
  where d.id = p_id and d.scope not in ('sample', 'benchmark')
    and (o.supplier_id = d.supplier_id or public.plain_code(v.supplier_tax_id) = public.plain_code(i.supplier_tax_id)
      or public.plain_name(v.supplier_name) = public.plain_name(i.supplier_name))
  order by o.received_at, o.id limit 100
$$;

revoke all on function public.reserve_guest(text, integer, integer), public.open_guest(uuid),
  public.start_guest_sample(uuid, text, text, text, text, integer, date) from public, anon, authenticated;
grant execute on function public.reserve_guest(text, integer, integer), public.open_guest(uuid),
  public.start_guest_sample(uuid, text, text, text, text, integer, date) to service_role;
