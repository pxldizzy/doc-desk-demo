-- Doc Desk, stage 3: which bank accounts are known, and which approval made them known.

-- Written forms do not matter: "TEST-TAX 1004" and "test-tax-1004" are one number.
create function public.plain_code(p_text text) returns text
language sql immutable set search_path = '' as $$
  select nullif(upper(regexp_replace(coalesce(p_text, ''), '[^0-9A-Za-z]', '', 'g')), '')
$$;
create function public.plain_name(p_text text) returns text
language sql immutable set search_path = '' as $$
  select nullif(lower(regexp_replace(trim(coalesce(p_text, '')), '\s+', ' ', 'g')), '')
$$;

-- The approval that made a supplier known; empty for suppliers loaded by the owner. No foreign key on purpose:
-- a second link between documents and suppliers would make the queries of the site ambiguous.
alter table public.suppliers add column added_by_document uuid;
grant select (added_by_document) on public.suppliers to authenticated;

create table public.supplier_accounts (
  id uuid primary key default gen_random_uuid(),
  supplier_id uuid not null references public.suppliers (id) on delete cascade,
  bank_hash text not null,
  bank_last4 text check (bank_last4 ~ '^[0-9A-Z]{4}$'),
  added_by_document uuid,
  created_at timestamptz not null default now(),
  unique (supplier_id, bank_hash)
);
alter table public.supplier_accounts enable row level security;
create policy "with supplier" on public.supplier_accounts for select to authenticated
  using (exists (select 1 from public.suppliers s where s.id = supplier_id));
revoke all on public.supplier_accounts from anon, authenticated;
grant select (id, supplier_id, bank_last4, added_by_document, created_at) on public.supplier_accounts to authenticated;
grant select, insert, update, delete on public.supplier_accounts to service_role;

insert into public.supplier_accounts (supplier_id, bank_hash, bank_last4, created_at)
  select id, bank_hash, bank_last4, created_at from public.suppliers where bank_hash is not null;

-- Suppliers loaded by the scripts bring their first account with them.
create function public.keep_first_account() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    delete from public.supplier_accounts where supplier_id = new.id and bank_hash = old.bank_hash and added_by_document is null;
  end if;
  if new.bank_hash is not null then
    insert into public.supplier_accounts (supplier_id, bank_hash, bank_last4) values (new.id, new.bank_hash, new.bank_last4)
      on conflict (supplier_id, bank_hash) do nothing;
  end if;
  return null;
end $$;
create trigger suppliers_first_account after insert or update of bank_hash on public.suppliers
  for each row execute function public.keep_first_account();

-- As before, plus every known account of the supplier. When a waiting invoice is checked again, a copy that arrived
-- later counts only once it is approved: otherwise the first invoice would become a duplicate of its own copy.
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
    where s.scope = me.scope
      and case when v_tax is not null then public.plain_code(s.tax_id) = v_tax else lower(s.name) = v_name end
    order by s.created_at limit 1;

  select d.id into v_file from public.documents d
    where d.scope = me.scope and d.id <> me.id and d.file_hash = me.file_hash and d.status <> 'failed'
      and ((d.received_at, d.id) < (me.received_at, me.id) or d.status in ('approved', 'auto_approved'))
    order by d.received_at, d.id limit 1;

  with others as (
    select d.id, d.received_at, i.invoice_number, i.issue_date, i.total, i.currency
    from public.documents d join public.invoices i on i.document_id = d.id
    where d.scope = me.scope and d.id <> me.id and d.status not in ('failed', 'received', 'extracting')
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

revoke all on function public.plain_code(text), public.plain_name(text), public.keep_first_account() from public, anon, authenticated;
grant execute on function public.plain_code(text), public.plain_name(text) to service_role;
