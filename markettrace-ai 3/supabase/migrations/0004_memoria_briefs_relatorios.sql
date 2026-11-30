-- 0004: memória empresarial governada, briefs de inteligência e relatórios.
-- Tudo é isolado por empresa (RLS). Aplicar somente no projeto Supabase da MarketTrace AI.

create type public.memory_status as enum ('pending', 'approved', 'archived');
create type public.brief_status as enum ('running', 'done', 'error');

-- ------------------------------------------------------------ memória empresarial
create table public.memory_items (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 200),
  content text not null check (char_length(btrim(content)) >= 1),
  category text check (category is null or char_length(category) <= 60),
  status public.memory_status not null default 'pending',
  version integer not null default 1,
  created_by uuid not null references public.profiles (id),
  approved_by uuid references public.profiles (id),
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memory_items_org_idx on public.memory_items (organization_id, status);

create table public.memory_item_versions (
  id bigint generated always as identity primary key,
  memory_item_id uuid not null references public.memory_items (id) on delete cascade,
  version integer not null,
  title text not null,
  content text not null,
  changed_by uuid,
  created_at timestamptz not null default now()
);

create function public.memory_items_before_write()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  if tg_op = 'UPDATE' then
    if new.title is distinct from old.title or new.content is distinct from old.content then
      new.version = old.version + 1;
    end if;
    if new.status = 'approved' and old.status is distinct from 'approved' then
      new.approved_by = auth.uid();
      new.approved_at = now();
    end if;
  elsif tg_op = 'INSERT' and new.status = 'approved' then
    new.approved_by = auth.uid();
    new.approved_at = now();
  end if;
  return new;
end;
$$;

create function public.memory_items_after_write()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.version is distinct from old.version then
    insert into public.memory_item_versions (memory_item_id, version, title, content, changed_by)
    values (new.id, new.version, new.title, new.content, auth.uid());
  end if;
  return new;
end;
$$;

create trigger memory_items_before before insert or update on public.memory_items
  for each row execute function public.memory_items_before_write();
create trigger memory_items_after after insert or update on public.memory_items
  for each row execute function public.memory_items_after_write();

-- ------------------------------------------------------------ briefs (escritos só pela Edge Function)
create table public.briefs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  created_by uuid not null references public.profiles (id),
  question text not null check (char_length(btrim(question)) >= 5),
  context text,
  status public.brief_status not null default 'running',
  result_markdown text,
  model text,
  error_message text,
  usage jsonb,
  memory_item_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  completed_at timestamptz
);
create index briefs_org_idx on public.briefs (organization_id, created_at desc);

-- ------------------------------------------------------------ relatórios
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  brief_id uuid references public.briefs (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 2 and 200),
  content_markdown text not null check (char_length(btrim(content_markdown)) >= 1),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reports_org_idx on public.reports (organization_id, created_at desc);

create function public.reports_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger reports_updated before update on public.reports
  for each row execute function public.reports_before_update();

-- ------------------------------------------------------------ RLS
alter table public.memory_items enable row level security;
alter table public.memory_item_versions enable row level security;
alter table public.briefs enable row level security;
alter table public.reports enable row level security;

-- memória: todos da empresa leem; membros propõem (pendente); dono/admin aprovam, editam e arquivam
create policy memory_select on public.memory_items
  for select to authenticated using (public.is_org_member(organization_id));

create policy memory_insert on public.memory_items
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and (
      public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
      or (public.has_org_role(organization_id, array['member']::public.org_role[]) and status = 'pending')
    )
  );

create policy memory_update on public.memory_items
  for update to authenticated
  using (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and status = 'pending'
        and public.has_org_role(organization_id, array['member']::public.org_role[]))
  )
  with check (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and status = 'pending'
        and public.has_org_role(organization_id, array['member']::public.org_role[]))
  );

create policy memory_delete on public.memory_items
  for delete to authenticated
  using (public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[]));

create policy memory_versions_select on public.memory_item_versions
  for select to authenticated
  using (exists (
    select 1 from public.memory_items m
    where m.id = memory_item_id and public.is_org_member(m.organization_id)
  ));

-- briefs: membros da empresa leem; só a Edge Function (service role) escreve
create policy briefs_select on public.briefs
  for select to authenticated using (public.is_org_member(organization_id));

-- relatórios: todos leem; dono/admin/membro criam; autor ou dono/admin editam e apagam
create policy reports_select on public.reports
  for select to authenticated using (public.is_org_member(organization_id));

create policy reports_insert on public.reports
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.has_org_role(organization_id, array['owner', 'admin', 'member']::public.org_role[])
    and (
      brief_id is null
      or exists (select 1 from public.briefs b where b.id = brief_id and b.organization_id = reports.organization_id)
    )
  );

create policy reports_update on public.reports
  for update to authenticated
  using (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and public.has_org_role(organization_id, array['member']::public.org_role[]))
  )
  with check (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and public.has_org_role(organization_id, array['member']::public.org_role[]))
  );

create policy reports_delete on public.reports
  for delete to authenticated
  using (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and public.has_org_role(organization_id, array['member']::public.org_role[]))
  );

-- ------------------------------------------------------------ permissões de API (mínimo necessário)
revoke all on public.memory_items, public.memory_item_versions, public.briefs, public.reports
  from anon, authenticated;
revoke all on function public.memory_items_before_write(), public.memory_items_after_write(),
  public.reports_before_update() from public, anon, authenticated;

grant select on public.memory_items, public.memory_item_versions, public.briefs, public.reports
  to authenticated;
grant insert (organization_id, title, content, category, status, created_by)
  on public.memory_items to authenticated;
grant update (title, content, category, status) on public.memory_items to authenticated;
grant delete on public.memory_items to authenticated;
grant insert (organization_id, brief_id, title, content_markdown, created_by)
  on public.reports to authenticated;
grant update (title, content_markdown) on public.reports to authenticated;
grant delete on public.reports to authenticated;

-- ------------------------------------------------------------ biblioteca de fontes (pesquisa registrada por pessoas)
create table public.research_sources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 2 and 200),
  url text check (url is null or (char_length(url) <= 2000 and url ~* '^https?://')),
  finding text not null check (char_length(btrim(finding)) >= 1),
  created_by uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index research_sources_org_idx on public.research_sources (organization_id, created_at desc);

alter table public.research_sources enable row level security;

create policy research_select on public.research_sources
  for select to authenticated using (public.is_org_member(organization_id));
create policy research_insert on public.research_sources
  for insert to authenticated
  with check (
    created_by = auth.uid()
    and public.has_org_role(organization_id, array['owner', 'admin', 'member']::public.org_role[])
  );
create policy research_update on public.research_sources
  for update to authenticated
  using (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and public.has_org_role(organization_id, array['member']::public.org_role[]))
  )
  with check (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and public.has_org_role(organization_id, array['member']::public.org_role[]))
  );
create policy research_delete on public.research_sources
  for delete to authenticated
  using (
    public.has_org_role(organization_id, array['owner', 'admin']::public.org_role[])
    or (created_by = auth.uid() and public.has_org_role(organization_id, array['member']::public.org_role[]))
  );

revoke all on public.research_sources from anon, authenticated;
grant select on public.research_sources to authenticated;
grant insert (organization_id, title, url, finding, created_by) on public.research_sources to authenticated;
grant update (title, url, finding) on public.research_sources to authenticated;
grant delete on public.research_sources to authenticated;
