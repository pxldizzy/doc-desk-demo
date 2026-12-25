-- Doc Desk, stage 1: core tables, status rules, row level security.

create type public.doc_scope as enum ('sample', 'live', 'guest', 'benchmark');
create type public.doc_status as enum (
  'received', 'extracting', 'needs_review', 'auto_approved', 'approved', 'rejected', 'failed'
);
create type public.doc_source as enum ('upload', 'email');
create type public.user_role as enum ('owner', 'guest');
create type public.check_result as enum ('pass', 'fail', 'skipped');

-- Declared in order of importance: the first failed code is the document's main reason.
create type public.check_code as enum (
  'bank_changed', 'duplicate', 'not_invoice', 'sum_mismatch', 'possible_duplicate',
  'missing_field', 'quote_not_found', 'bad_date', 'high_amount', 'new_supplier', 'no_text_layer'
);

create table public.profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role public.user_role not null default 'guest',
  created_at timestamptz not null default now()
);

create table public.app_settings (
  id boolean primary key default true check (id),
  timezone text not null default 'UTC',
  sample_now timestamptz not null,
  high_amount_limits jsonb not null default '{}'::jsonb
);

create table public.suppliers (
  id uuid primary key default gen_random_uuid(),
  scope public.doc_scope not null,
  name text not null check (name <> ''),
  tax_id text,
  bank_last4 text check (bank_last4 ~ '^[0-9A-Z]{4}$'),
  bank_hash text,
  created_at timestamptz not null default now(),
  unique (scope, tax_id)
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  scope public.doc_scope not null,
  status public.doc_status not null default 'received',
  source public.doc_source not null,
  file_name text not null,
  file_path text,
  file_hash text not null,
  supplier_id uuid references public.suppliers (id),
  primary_reason public.check_code,
  received_at timestamptz not null default now(),
  decided_at timestamptz,
  failed_at timestamptz,
  outcome_at timestamptz generated always as (coalesce(decided_at, failed_at)) stored,
  decided_by uuid references public.profiles (user_id) on delete set null,
  reject_reason text,
  next_attempt_at timestamptz,
  guest_id uuid references auth.users (id) on delete cascade,
  constraint decided_at_matches_status
    check ((decided_at is not null) = (status in ('auto_approved', 'approved', 'rejected'))),
  constraint failed_at_matches_status check ((failed_at is not null) = (status = 'failed')),
  constraint outcome_after_received check (coalesce(decided_at, failed_at) >= received_at),
  constraint review_has_reason check (status <> 'needs_review' or primary_reason is not null),
  constraint auto_has_no_reason check (status <> 'auto_approved' or primary_reason is null),
  constraint reject_has_reason check (status <> 'rejected' or reject_reason is not null),
  constraint guest_scope_has_guest check ((scope = 'guest') = (guest_id is not null))
);

create table public.invoices (
  document_id uuid primary key references public.documents (id) on delete cascade,
  invoice_number text,
  issue_date date,
  due_date date,
  currency text check (currency ~ '^[A-Z]{3}$'),
  subtotal numeric(14, 2),
  tax numeric(14, 2),
  total numeric(14, 2),
  bank_account text
);

create table public.line_items (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.invoices (document_id) on delete cascade,
  position integer not null check (position > 0),
  description text not null,
  quantity numeric(14, 3) not null,
  unit_price numeric(14, 4) not null,
  amount numeric(14, 2) not null,
  unique (document_id, position)
);

create table public.checks (
  document_id uuid not null references public.documents (id) on delete cascade,
  code public.check_code not null,
  result public.check_result not null,
  message text,
  related_document_id uuid references public.documents (id) on delete set null,
  primary key (document_id, code),
  constraint failed_check_has_message check (result <> 'fail' or message is not null)
);

create table public.events (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.documents (id) on delete cascade,
  from_status public.doc_status,
  to_status public.doc_status not null,
  actor_id uuid,
  actor_label text not null,
  message text,
  created_at timestamptz not null default now()
);

create index documents_queue_idx on public.documents (scope, status, received_at);
create index documents_outcome_idx on public.documents (scope, outcome_at);
create index documents_supplier_idx on public.documents (supplier_id);
create index documents_file_hash_idx on public.documents (scope, file_hash);
create index documents_guest_idx on public.documents (guest_id) where guest_id is not null;
create index events_document_idx on public.events (document_id, id);

-- Only these status changes are possible, whoever asks for them.
create function public.guard_document_status() returns trigger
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
  ) then
    raise exception 'Status change % -> % is not allowed', old.status, new.status
      using errcode = 'check_violation';
  end if;
  return new;
end $$;

create trigger documents_guard_status before update of status on public.documents
  for each row execute function public.guard_document_status();

-- Every status change writes itself to the history.
-- app.event_* settings are used only by server scripts that load past data.
create function public.log_document_status() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.status = old.status then
    return null;
  end if;
  insert into public.events
    (document_id, from_status, to_status, actor_id, actor_label, message, created_at)
  values (
    new.id,
    case when tg_op = 'UPDATE' then old.status end,
    new.status,
    auth.uid(),
    coalesce(nullif(current_setting('app.event_actor', true), ''),
             case when auth.uid() is null then 'System' else 'User' end),
    nullif(current_setting('app.event_message', true), ''),
    coalesce(nullif(current_setting('app.event_at', true), '')::timestamptz, now())
  );
  return null;
end $$;

create trigger documents_log_status after insert or update of status on public.documents
  for each row execute function public.log_document_status();

-- Who is asking. Kept outside the public API schema.
create schema private;
grant usage on schema private to authenticated;

create function private.my_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select role from public.profiles where user_id = (select auth.uid())
$$;
revoke all on function private.my_role() from public;
grant execute on function private.my_role() to authenticated;

alter table public.profiles enable row level security;
alter table public.app_settings enable row level security;
alter table public.suppliers enable row level security;
alter table public.documents enable row level security;
alter table public.invoices enable row level security;
alter table public.line_items enable row level security;
alter table public.checks enable row level security;
alter table public.events enable row level security;

create policy "own profile" on public.profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy "known users read settings" on public.app_settings for select to authenticated
  using ((select private.my_role()) is not null);
create policy "owner all, guest sample" on public.suppliers for select to authenticated
  using ((select private.my_role()) = 'owner'
         or ((select private.my_role()) = 'guest' and scope = 'sample'));
create policy "owner all, guest sample and own" on public.documents for select to authenticated
  using ((select private.my_role()) = 'owner'
         or ((select private.my_role()) = 'guest'
             and (scope = 'sample' or guest_id = (select auth.uid()))));
-- Child rows are visible exactly when their document is.
create policy "with document" on public.invoices for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));
create policy "with document" on public.line_items for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));
create policy "with document" on public.checks for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));
create policy "with document" on public.events for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));

-- Stage 1 is read-only for every signed-in user; nothing at all without sign-in.
revoke all on all tables in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
grant select on public.profiles, public.app_settings, public.documents, public.invoices,
  public.line_items, public.checks, public.events to authenticated;
grant select (id, scope, name, tax_id, bank_last4, created_at) on public.suppliers to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage on all sequences in schema public to service_role;
