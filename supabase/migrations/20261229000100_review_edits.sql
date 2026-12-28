-- Doc Desk, stage 3: what a person corrects, and a way back from a decision. Adds columns and tables, changes no existing row.

-- Grows with every change made on the Review screen, so a second tab cannot save over newer values.
alter table public.documents add column version integer not null default 1;

-- What the AI had read, kept aside at the first correction and never changed after that.
alter table public.invoices add column ai_values jsonb;

-- After a correction every check may pass, and an auto-approved document can be returned: both wait without a reason.
alter table public.documents drop constraint review_has_reason;

create table public.field_edits (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents (id) on delete cascade,
  field text not null check (field in ('supplier', 'tax_id', 'invoice_number', 'issue_date', 'due_date', 'currency',
    'subtotal', 'tax', 'total', 'bank_account', 'line', 'is_invoice')),
  line integer check (line > 0),
  old_value text,
  new_value text,
  actor_id uuid,
  actor_label text not null,
  created_at timestamptz not null default now(),
  constraint line_has_number check ((field = 'line') = (line is not null)),
  constraint something_changed check (old_value is distinct from new_value)
);
create index field_edits_document_idx on public.field_edits (document_id, id);
alter table public.field_edits enable row level security;
create policy "with document" on public.field_edits for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));
revoke all on public.field_edits from anon, authenticated;
grant select on public.field_edits to authenticated;
grant select, insert, update, delete on public.field_edits to service_role;

-- Every press of a button has its own number. The same number again gets the first answer and changes nothing.
create table public.review_actions (
  request_id uuid primary key,
  document_id uuid not null references public.documents (id) on delete cascade,
  action text not null check (action in ('edit', 'approve', 'reject', 'reopen')),
  created_at timestamptz not null default now()
);
alter table public.review_actions enable row level security;
revoke all on public.review_actions from anon, authenticated;
grant select, insert, update, delete on public.review_actions to service_role;

alter table public.events add column details jsonb;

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
    -- Return to review. Sample data is read-only for everyone.
    or (old.status in ('approved', 'rejected', 'auto_approved') and new.status = 'needs_review' and old.scope <> 'sample')
  ) then
    raise exception 'Status change % -> % is not allowed', old.status, new.status
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create or replace function public.log_document_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return null;
  end if;
  insert into public.events
    (document_id, from_status, to_status, actor_id, actor_label, message, details, created_at)
  values (
    new.id,
    case when tg_op = 'UPDATE' then old.status end,
    new.status,
    coalesce(auth.uid(), nullif(current_setting('app.event_actor_id', true), '')::uuid),
    coalesce(nullif(current_setting('app.event_actor', true), ''),
             case when auth.uid() is null then 'System' else 'User' end),
    nullif(current_setting('app.event_message', true), ''),
    nullif(current_setting('app.event_details', true), '')::jsonb,
    coalesce(nullif(current_setting('app.event_at', true), '')::timestamptz, now())
  );
  return null;
end $$;

-- A document that waits without a reason is not stopped by any check.
create or replace function public.overview_reasons(p_scope public.doc_scope)
returns table (reason public.check_code, documents bigint)
language sql stable set search_path = '' as $$
  select primary_reason, count(*) from public.document_rows
  where scope = p_scope and status = 'needs_review' and primary_reason is not null
  group by primary_reason order by count(*) desc, primary_reason
$$;
