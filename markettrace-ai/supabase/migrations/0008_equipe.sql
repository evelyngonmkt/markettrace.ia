-- 0008 · Equipe: convites e níveis de acesso
-- Níveis (mesmos valores já usados no banco): owner = Super admin · admin = Admin · member = Editor · viewer = Leitor.
-- Só o Super admin configura o app (dados da empresa, logomarca, equipe). O Admin continua aprovando memória e documentos.
-- Pode rodar mais de uma vez.

create table if not exists public.organization_invites (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (
    email = lower(btrim(email)) and char_length(email) between 5 and 254 and position('@' in email) > 1
  ),
  role public.org_role not null,
  invited_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, email)
);

create index if not exists organization_invites_email_idx on public.organization_invites (email);

alter table public.organization_invites enable row level security;

drop policy if exists invites_select on public.organization_invites;
create policy invites_select on public.organization_invites
  for select to authenticated
  using (public.has_org_role(organization_id, array['owner']::public.org_role[]));
-- sem políticas de escrita: convidar, aceitar e cancelar só pelas funções abaixo.

-- Configurar o app (dados da empresa e logomarca) passa a ser só do Super admin.
drop policy if exists organizations_update on public.organizations;
create policy organizations_update on public.organizations
  for update to authenticated
  using (public.has_org_role(id, array['owner']::public.org_role[]))
  with check (public.has_org_role(id, array['owner']::public.org_role[]));

drop policy if exists org_logos_insert on storage.objects;
drop policy if exists org_logos_update on storage.objects;
drop policy if exists org_logos_delete on storage.objects;
create policy org_logos_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'org-logos'
    and public.has_org_role(public.org_from_path(name), array['owner']::public.org_role[]));
create policy org_logos_update on storage.objects
  for update to authenticated
  using (bucket_id = 'org-logos'
    and public.has_org_role(public.org_from_path(name), array['owner']::public.org_role[]))
  with check (bucket_id = 'org-logos'
    and public.has_org_role(public.org_from_path(name), array['owner']::public.org_role[]));
create policy org_logos_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'org-logos'
    and public.has_org_role(public.org_from_path(name), array['owner']::public.org_role[]));

-- ---------------------------------------------------------------- funções

create or replace function public.invite_member(p_org uuid, p_email text, p_role public.org_role)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  mail text := lower(btrim(p_email));
  target uuid;
begin
  if uid is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Só o Super admin pode convidar pessoas.' using errcode = '42501';
  end if;
  if mail is null or char_length(mail) < 5 or char_length(mail) > 254 or position('@' in mail) < 2 then
    raise exception 'Informe um e-mail válido.' using errcode = '22023';
  end if;

  -- Já tem conta confirmada: entra direto. Senão, fica o convite esperando a pessoa criar/confirmar a conta.
  select u.id into target from auth.users u
  where lower(u.email) = mail and u.email_confirmed_at is not null
  limit 1;

  if target is not null then
    if exists (select 1 from public.organization_members m
               where m.organization_id = p_org and m.user_id = target) then
      raise exception 'Esta pessoa já faz parte da equipe.' using errcode = '23505';
    end if;
    insert into public.organization_members (organization_id, user_id, role)
    values (p_org, target, p_role);
    insert into public.audit_log (organization_id, actor_id, action, details)
    values (p_org, uid, 'member.added', jsonb_build_object('email', mail, 'role', p_role));
    return 'added';
  end if;

  insert into public.organization_invites (organization_id, email, role, invited_by)
  values (p_org, mail, p_role, uid)
  on conflict (organization_id, email) do update
    set role = excluded.role, invited_by = excluded.invited_by, created_at = now();
  insert into public.audit_log (organization_id, actor_id, action, details)
  values (p_org, uid, 'member.invited', jsonb_build_object('email', mail, 'role', p_role));
  return 'invited';
end;
$$;

-- Chamada pelo app logo após o login: quem tem convite pendente para o próprio e-mail (confirmado) entra na equipe.
create or replace function public.accept_my_invites()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  mail text;
  n integer := 0;
  inv record;
begin
  if uid is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;
  select lower(u.email) into mail from auth.users u
  where u.id = uid and u.email_confirmed_at is not null;
  if mail is null then
    return 0;
  end if;
  for inv in
    delete from public.organization_invites i where i.email = mail
    returning i.organization_id, i.role
  loop
    insert into public.organization_members (organization_id, user_id, role)
    values (inv.organization_id, uid, inv.role)
    on conflict (organization_id, user_id) do nothing;
    insert into public.audit_log (organization_id, actor_id, action, details)
    values (inv.organization_id, uid, 'invite.accepted', jsonb_build_object('email', mail, 'role', inv.role));
    n := n + 1;
  end loop;
  return n;
end;
$$;

create or replace function public.cancel_invite(p_invite uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  inv public.organization_invites;
begin
  if uid is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;
  select * into inv from public.organization_invites where id = p_invite;
  if inv.id is null or not public.has_org_role(inv.organization_id, array['owner']::public.org_role[]) then
    raise exception 'Convite não encontrado.' using errcode = '42501';
  end if;
  delete from public.organization_invites where id = p_invite;
  insert into public.audit_log (organization_id, actor_id, action, details)
  values (inv.organization_id, uid, 'invite.canceled', jsonb_build_object('email', inv.email));
end;
$$;

create or replace function public.set_member_role(p_org uuid, p_user uuid, p_role public.org_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  old_role public.org_role;
begin
  if uid is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Só o Super admin altera acessos.' using errcode = '42501';
  end if;
  select m.role into old_role from public.organization_members m
  where m.organization_id = p_org and m.user_id = p_user;
  if old_role is null then
    raise exception 'Pessoa não encontrada na equipe.' using errcode = 'P0002';
  end if;
  if old_role = 'owner' and p_role <> 'owner' and not exists (
    select 1 from public.organization_members m
    where m.organization_id = p_org and m.role = 'owner' and m.user_id <> p_user
  ) then
    raise exception 'A empresa precisa ter ao menos um Super admin.' using errcode = '23514';
  end if;
  update public.organization_members set role = p_role
  where organization_id = p_org and user_id = p_user;
  insert into public.audit_log (organization_id, actor_id, action, details)
  values (p_org, uid, 'member.role_changed',
          jsonb_build_object('user_id', p_user, 'from', old_role, 'to', p_role));
end;
$$;

create or replace function public.remove_member(p_org uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  old_role public.org_role;
begin
  if uid is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;
  if not public.has_org_role(p_org, array['owner']::public.org_role[]) then
    raise exception 'Só o Super admin remove pessoas.' using errcode = '42501';
  end if;
  select m.role into old_role from public.organization_members m
  where m.organization_id = p_org and m.user_id = p_user;
  if old_role is null then
    raise exception 'Pessoa não encontrada na equipe.' using errcode = 'P0002';
  end if;
  if old_role = 'owner' and not exists (
    select 1 from public.organization_members m
    where m.organization_id = p_org and m.role = 'owner' and m.user_id <> p_user
  ) then
    raise exception 'A empresa precisa ter ao menos um Super admin.' using errcode = '23514';
  end if;
  delete from public.organization_members where organization_id = p_org and user_id = p_user;
  insert into public.audit_log (organization_id, actor_id, action, details)
  values (p_org, uid, 'member.removed', jsonb_build_object('user_id', p_user, 'role', old_role));
end;
$$;

-- ---------------------------------------------------------------- permissões de API
revoke all on public.organization_invites from anon, authenticated;
grant select on public.organization_invites to authenticated;

revoke all on function public.invite_member(uuid, text, public.org_role) from public, anon, authenticated;
revoke all on function public.accept_my_invites() from public, anon, authenticated;
revoke all on function public.cancel_invite(uuid) from public, anon, authenticated;
revoke all on function public.set_member_role(uuid, uuid, public.org_role) from public, anon, authenticated;
revoke all on function public.remove_member(uuid, uuid) from public, anon, authenticated;
grant execute on function public.invite_member(uuid, text, public.org_role) to authenticated;
grant execute on function public.accept_my_invites() to authenticated;
grant execute on function public.cancel_invite(uuid) to authenticated;
grant execute on function public.set_member_role(uuid, uuid, public.org_role) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, insert, update, delete on public.organization_invites to service_role;
  end if;
end $$;
