-- Doc Desk, stage 2: a closed place for the files.

-- No policies are added for this bucket on purpose: without a one-time link made by the server
-- nobody can put a file here, read it or list what is inside.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

-- A link was given out, but no document was made of the file yet.
create table public.uploads (
  id uuid primary key default gen_random_uuid(),
  scope public.doc_scope not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  file_name text not null check (length(file_name) between 1 and 200),
  file_path text not null unique,
  mime_type text not null,
  size_bytes integer not null check (size_bytes between 1 and 10485760),
  created_at timestamptz not null default now()
);
create index uploads_created_idx on public.uploads (created_at);
alter table public.uploads enable row level security;
revoke all on public.uploads from anon, authenticated;
grant select, insert, update, delete on public.uploads to service_role;

-- Turns a finished upload into a document. Runs once: the upload row disappears in the same step.
create function public.complete_upload(p_upload uuid, p_hash text)
returns table (document_id uuid, failed_document_id uuid)
language plpgsql set search_path = '' as $$
declare
  u public.uploads;
  v_failed uuid;
begin
  -- One at a time, so the same file sent twice at once is still noticed.
  perform pg_advisory_xact_lock(hashtext('docdesk-complete-upload'));
  delete from public.uploads where id = p_upload returning * into u;
  if not found then
    return query select d.id, null::uuid from public.documents d where d.id = p_upload;
    return;
  end if;

  -- The same file failed before and nothing newer replaced it: offer Try again there instead of a copy.
  if not exists (select 1 from public.documents d
                 where d.scope = u.scope and d.file_hash = p_hash and d.status <> 'failed') then
    select d.id into v_failed from public.documents d
      where d.scope = u.scope and d.file_hash = p_hash and d.status = 'failed'
      order by d.received_at desc limit 1;
    if v_failed is not null then
      return query select null::uuid, v_failed;
      return;
    end if;
  end if;

  perform set_config('app.event_actor', 'User', true);
  insert into public.documents (id, scope, source, file_name, file_path, file_hash, mime_type, size_bytes)
  values (u.id, u.scope, 'upload', u.file_name, u.file_path, p_hash, u.mime_type, u.size_bytes);
  return query select u.id, null::uuid;
end $$;

revoke all on function public.complete_upload(uuid, text) from public, anon, authenticated;
grant execute on function public.complete_upload(uuid, text) to service_role;
