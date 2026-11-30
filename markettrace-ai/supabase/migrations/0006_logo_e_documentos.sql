-- 0006: logomarca da empresa e documentos (manual da marca, PDFs, textos).
-- Os arquivos ficam no Supabase Storage (buckets privados); o banco guarda só o caminho e o texto extraído.

-- ------------------------------------------------------------ logomarca
alter table public.organizations add column logo_path text;
alter table public.organizations
  add constraint organizations_logo_path_check
  check (logo_path is null or (char_length(logo_path) <= 300 and logo_path like id::text || '/%'));
grant update (logo_path) on public.organizations to authenticated;

-- ------------------------------------------------------------ documentos
create type public.document_kind as enum ('brand_manual', 'reference', 'report_source');
create type public.extraction_status as enum ('pending', 'done', 'error', 'unsupported');

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  kind public.document_kind not null default 'reference',
  name text not null check (char_length(btrim(name)) between 1 and 200),
  mime_type text not null check (char_length(mime_type) <= 100),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  storage_path text not null unique check (char_length(storage_path) <= 400),
  extraction_status public.extraction_status not null default 'pending',
  extracted_text text,
  extraction_error text,
  use_in_ai boolean not null default true,
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  constraint documents_path_in_org check (storage_path like organization_id::text || '/%')
);
create index documents_org_idx on public.documents (organization_id, created_at desc);

alter table public.documents enable row level security;

-- Todos da empresa leem. Dono/admin/membro anexam; manual da marca só dono/admin.
create policy documents_select on public.documents
  for select to authenticated using (public.is_org_member(organization_id));

create policy documents_insert on public.documents
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.has_org_role(organization_id, array['owner', 'admin', 'member']::public.org_role[])
    and (kind <> 'brand_manual' or public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]))
  );

create policy documents_update on public.documents
  for update to authenticated
  using (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and kind <> 'brand_manual'
        and public.has_org_role(organization_id, array['member']::public.org_role[]))
  )
  with check (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and kind <> 'brand_manual'
        and public.has_org_role(organization_id, array['member']::public.org_role[]))
  );

create policy documents_delete on public.documents
  for delete to authenticated
  using (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and kind <> 'brand_manual'
        and public.has_org_role(organization_id, array['member']::public.org_role[]))
  );

revoke all on public.documents from anon, authenticated;
grant select on public.documents to authenticated;
-- extraction_* e extracted_text só a Edge Function (service role) escreve
grant insert (organization_id, kind, name, mime_type, size_bytes, storage_path, use_in_ai, created_by)
  on public.documents to authenticated;
grant update (kind, name, use_in_ai) on public.documents to authenticated;
grant delete on public.documents to authenticated;

-- ------------------------------------------------------------ Storage
-- A primeira pasta do caminho é sempre o id da empresa: <empresa>/<arquivo>.
create function public.org_from_path(p_name text)
returns uuid
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(p_name, '/', 1) ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      then split_part(p_name, '/', 1)::uuid
    else null
  end
$$;
revoke all on function public.org_from_path(text) from public, anon;
grant execute on function public.org_from_path(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('org-logos', 'org-logos', false, 2097152, array['image/png', 'image/jpeg', 'image/webp']),
  ('org-documents', 'org-documents', false, 10485760,
    array['application/pdf', 'text/plain', 'text/markdown', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- logomarca: membros veem; dono/admin enviam, trocam e apagam
create policy org_logos_select on storage.objects
  for select to authenticated
  using (bucket_id = 'org-logos' and public.is_org_member(public.org_from_path(name)));
create policy org_logos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'org-logos'
    and public.has_org_role(public.org_from_path(name), array['owner', 'admin']::public.org_role[]));
create policy org_logos_update on storage.objects
  for update to authenticated
  using (bucket_id = 'org-logos'
    and public.has_org_role(public.org_from_path(name), array['owner', 'admin']::public.org_role[]))
  with check (bucket_id = 'org-logos'
    and public.has_org_role(public.org_from_path(name), array['owner', 'admin']::public.org_role[]));
create policy org_logos_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'org-logos'
    and public.has_org_role(public.org_from_path(name), array['owner', 'admin']::public.org_role[]));

-- documentos: membros leem; dono/admin/membro enviam; só se apaga arquivo órfão
-- (a linha em public.documents já foi apagada pela regra dela).
create policy org_documents_select on storage.objects
  for select to authenticated
  using (bucket_id = 'org-documents' and public.is_org_member(public.org_from_path(name)));
create policy org_documents_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'org-documents'
    and public.has_org_role(public.org_from_path(name), array['owner', 'admin', 'member']::public.org_role[]));
create policy org_documents_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'org-documents'
    and public.has_org_role(public.org_from_path(name), array['owner', 'admin', 'member']::public.org_role[])
    and not exists (select 1 from public.documents d where d.storage_path = storage.objects.name));
