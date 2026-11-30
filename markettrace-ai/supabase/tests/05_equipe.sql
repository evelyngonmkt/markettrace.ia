-- Equipe: convites e níveis. Roda numa transação e termina com ROLLBACK.
begin;
create temp table ctx (k text primary key, v uuid);
grant all on ctx to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data, email_confirmed_at) values
  ('00000000-0000-0000-0000-00000000000a', 'dona@teste.com', '{"full_name":"Dona"}', now()),
  ('00000000-0000-0000-0000-00000000000b', 'admin@teste.com', '{"full_name":"Admin"}', now()),
  ('00000000-0000-0000-0000-00000000000c', 'editor@teste.com', '{"full_name":"Editor"}', now()),
  ('00000000-0000-0000-0000-00000000000d', 'novo@teste.com', '{"full_name":"Novo"}', null);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into ctx select 'org', public.create_organization('Empresa');

-- 1) Super admin convida: e-mail com conta confirmada entra direto; sem conta vira convite
do $$ declare o uuid := (select v from ctx where k = 'org'); begin
  assert public.invite_member(o, ' Admin@Teste.com ', 'admin') = 'added', 'conta existente entra direto';
  assert public.invite_member(o, 'editor@teste.com', 'member') = 'added';
  assert public.invite_member(o, 'ninguem@teste.com', 'viewer') = 'invited', 'sem conta vira convite';
  assert public.invite_member(o, 'novo@teste.com', 'member') = 'invited', 'conta NÃO confirmada vira convite, não entra direto';
  assert (select count(*) from public.organization_invites) = 2;
  assert (select role from public.organization_members where user_id = '00000000-0000-0000-0000-00000000000b') = 'admin';
  begin perform public.invite_member(o, 'admin@teste.com', 'viewer'); assert false, 'duplicado deveria falhar';
  exception when unique_violation then null; end;
  begin perform public.invite_member(o, 'sem-arroba', 'viewer'); assert false, 'e-mail inválido deveria falhar';
  exception when invalid_parameter_value then null; end;
end $$;

-- 2) Admin e Editor NÃO convidam, NÃO mudam acesso, NÃO removem, NÃO editam a empresa nem veem convites
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
do $$ declare o uuid := (select v from ctx where k = 'org'); n int; begin
  begin perform public.invite_member(o, 'x@teste.com', 'viewer'); assert false, 'admin não convida';
  exception when insufficient_privilege then null; end;
  begin perform public.set_member_role(o, '00000000-0000-0000-0000-00000000000c', 'viewer'); assert false, 'admin não muda acesso';
  exception when insufficient_privilege then null; end;
  begin perform public.remove_member(o, '00000000-0000-0000-0000-00000000000c'); assert false, 'admin não remove';
  exception when insufficient_privilege then null; end;
  update public.organizations set name = 'Invadida' where id = o;
  get diagnostics n = row_count;
  assert n = 0, 'admin não configura a empresa';
  assert (select count(*) from public.organization_invites) = 0, 'admin não vê convites';
  assert (select count(*) from public.organization_members where organization_id = o) = 3, 'admin vê a equipe';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
do $$ declare o uuid := (select v from ctx where k = 'org'); begin
  begin perform public.invite_member(o, 'x@teste.com', 'viewer'); assert false, 'editor não convida';
  exception when insufficient_privilege then null; end;
end $$;

-- 3) Escrita direta continua proibida
do $$ declare o uuid := (select v from ctx where k = 'org'); begin
  begin insert into public.organization_invites (organization_id, email, role) values (o, 'y@teste.com', 'owner');
    assert false, 'insert direto em convites deveria falhar';
  exception when insufficient_privilege then null; end;
  begin update public.organization_members set role = 'owner' where user_id = '00000000-0000-0000-0000-00000000000c';
    assert false, 'update direto de papel deveria falhar';
  exception when insufficient_privilege then null; end;
end $$;

-- 4) Aceitar convite: só com e-mail confirmado e só para o próprio e-mail
reset role;
update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-00000000000d';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
do $$ declare o uuid := (select v from ctx where k = 'org'); begin
  assert public.accept_my_invites() = 1, 'novo entra pelo convite';
  assert (select role from public.organization_members where user_id = '00000000-0000-0000-0000-00000000000d') = 'member';
  assert public.accept_my_invites() = 0, 'segunda chamada não faz nada';
end $$;
reset role;
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-0000-0000-00000000000e', 'ninguem@teste.com', null);
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000e', true);
do $$ begin
  assert public.accept_my_invites() = 0, 'e-mail não confirmado não aceita convite';
  assert (select count(*) from public.organization_members where user_id = '00000000-0000-0000-0000-00000000000e') = 0;
end $$;

-- 5) Super admin muda acesso, cancela convite, remove; nunca fica sem Super admin
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
do $$ declare o uuid := (select v from ctx where k = 'org'); i uuid; begin
  perform public.set_member_role(o, '00000000-0000-0000-0000-00000000000c', 'viewer');
  assert (select role from public.organization_members where user_id = '00000000-0000-0000-0000-00000000000c') = 'viewer';
  select id into i from public.organization_invites where email = 'ninguem@teste.com';
  perform public.cancel_invite(i);
  assert (select count(*) from public.organization_invites) = 0;
  begin perform public.set_member_role(o, '00000000-0000-0000-0000-00000000000a', 'admin'); assert false, 'último dono não rebaixa';
  exception when check_violation then null; end;
  begin perform public.remove_member(o, '00000000-0000-0000-0000-00000000000a'); assert false, 'último dono não sai';
  exception when check_violation then null; end;
  perform public.set_member_role(o, '00000000-0000-0000-0000-00000000000b', 'owner');
  perform public.remove_member(o, '00000000-0000-0000-0000-00000000000a');
end $$;
reset role;
do $$ declare o uuid := (select v from ctx where k = 'org'); begin
  assert (select count(*) from public.organization_members where organization_id = o) = 3, 'sobraram 3 pessoas';
  assert (select count(*) from public.audit_log where action like 'member.%' or action like 'invite.%') >= 8, 'ações registradas na auditoria';
end $$;

rollback;
select 'equipe OK' as resultado;
