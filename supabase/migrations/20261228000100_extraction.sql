-- Doc Desk, stage 2: what the AI returned, and what a document waits for. Adds only, changes no existing row.

-- Automated tests work in their own scope, so they never touch uploads of a person.
alter type public.doc_scope add value if not exists 'test';

alter table public.documents
  add column mime_type text,
  add column size_bytes integer check (size_bytes > 0),
  add column attempts integer not null default 0 check (attempts >= 0),
  add column claim_id uuid,
  add column claimed_at timestamptz,
  add column wait_reason text;

-- The supplier as printed on the invoice: an unknown one has no row in suppliers.
-- quotes: {"total": {"quote": "...", "page": 1}, ...}
alter table public.invoices
  add column supplier_name text,
  add column supplier_tax_id text,
  add column quotes jsonb not null default '{}'::jsonb;

alter table public.app_settings
  add column ai_daily_limit integer not null default 50 check (ai_daily_limit >= 0),
  add column ai_minute_limit integer not null default 5 check (ai_minute_limit >= 0),
  -- Lets the site notice that it was given a different BANK_HASH_KEY than the suppliers were saved with.
  add column bank_key_check text;

-- One row per request to the AI. Written before the request, so the daily limit also counts the ones that broke.
create table public.extractions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid references public.documents (id) on delete set null,
  scope public.doc_scope not null,
  model text not null,
  outcome text not null default 'started'
    check (outcome in ('started', 'ok', 'bad_json', 'rate_limited', 'timeout', 'error')),
  response jsonb,
  input_tokens integer,
  output_tokens integer,
  duration_ms integer,
  created_at timestamptz not null default now()
);
create index extractions_created_idx on public.extractions (created_at);
create index extractions_document_idx on public.extractions (document_id, created_at);
alter table public.extractions enable row level security;

create index documents_work_idx on public.documents (status, next_attempt_at)
  where status in ('received', 'extracting');

create or replace view public.document_rows with (security_invoker = true) as
select
  d.id, d.scope, d.status, d.source, d.file_name, d.primary_reason, d.reject_reason,
  d.received_at, d.decided_at, d.outcome_at, d.next_attempt_at,
  coalesce(s.name, i.supplier_name) as supplier_name,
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

-- Nobody signed in reads raw AI answers or the key check; the server does.
revoke all on public.extractions from anon, authenticated;
grant select, insert, update, delete on public.extractions to service_role;
revoke select on public.app_settings from authenticated;
grant select (id, timezone, sample_now, high_amount_limits, ai_daily_limit, ai_minute_limit)
  on public.app_settings to authenticated;
