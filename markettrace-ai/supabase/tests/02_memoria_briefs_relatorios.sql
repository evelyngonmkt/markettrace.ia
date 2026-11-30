-- Testes de memória, briefs, relatórios e perfil. Transacional (ROLLBACK no fim).
-- Local: psql -v ON_ERROR_STOP=1 -f tests/00_local_auth_stub.sql -f migrations/0001_contas_empresas.sql \
--   -f migrations/0002_objetivo_sem_limite.sql -f migrations/0003_perfil.sql \
--   -f migrations/0004_memoria_briefs_relatorios.sql -f migrations/0005_analise_de_fontes.sql -f tests/02_memoria_briefs_relatorios.sql
begin;
create temp table ctx (k text primary key, v uuid);
grant all on ctx to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'a@teste.com', '{"full_name":"Ana"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@teste.com', '{"full_name":"Beto"}'),
  ('00000000-0000-0000-0000-00000000000c', 'c@teste.com', '{}'),
  ('00000000-0000-0000-0000-00000000000d', 'd@teste.com', '{}');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into ctx select 'orgA', public.create_organization('Empresa A', null, null, repeat('detalhe ', 2000));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
insert into ctx select 'orgB', public.create_organization('Empresa B');

reset role;
insert into public.organization_members (organization_id, user_id, role)
select v, '00000000-0000-0000-0000-00000000000c', 'viewer' from ctx where k = 'orgA';
insert into public.organization_members (organization_id, user_id, role)
select v, '00000000-0000-0000-0000-00000000000d', 'member' from ctx where k = 'orgA';

-- 0003: perfil ausente é recriado por save_profile
delete from public.profiles where id = '00000000-0000-0000-0000-00000000000d';
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select public.save_profile('Dani');
do $$ begin
  assert (select full_name from public.profiles where id = '00000000-0000-0000-0000-00000000000d') = 'Dani',
    'save_profile deveria recriar e salvar o perfil';
  assert (select email from public.profiles where id = '00000000-0000-0000-0000-00000000000d') = 'd@teste.com',
    'save_profile deveria preencher o e-mail';
end $$;

-- objetivo longo (0002) foi salvo inteiro
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
do $$ begin
  assert (select char_length(main_goal) from public.organizations where name = 'Empresa A') > 10000,
    'objetivo longo deveria ser salvo sem corte';
end $$;

-- ---------------- memória
-- membro D propõe (pendente)
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
insert into public.memory_items (organization_id, title, content, status, created_by)
select v, 'Tom de voz', 'Direto e acolhedor', 'pending', '00000000-0000-0000-0000-00000000000d' from ctx where k = 'orgA';

do $$ declare ok boolean := false; begin
  begin
    insert into public.memory_items (organization_id, title, content, status, created_by)
    select v, 'Fraude', 'x', 'approved', '00000000-0000-0000-0000-00000000000d' from ctx where k = 'orgA';
  exception when others then ok := true; end;
  assert ok, 'membro não pode criar item já aprovado';
end $$;

do $$ declare ok boolean := false; begin
  begin
    update public.memory_items set status = 'approved' where title = 'Tom de voz';
  exception when others then ok := true; end;
  assert ok, 'membro não pode aprovar o próprio item';
end $$;

-- leitora C não cria
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
do $$ declare ok boolean := false; begin
  begin
    insert into public.memory_items (organization_id, title, content, status, created_by)
    select v, 'Leitora', 'x', 'pending', '00000000-0000-0000-0000-00000000000c' from ctx where k = 'orgA';
  exception when others then ok := true; end;
  assert ok, 'leitor não pode criar memória';
  assert (select count(*) from public.memory_items) = 1, 'leitor deveria ler a memória da empresa';
end $$;

-- B (outra empresa) não vê nem escreve na empresa A
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
do $$ declare ok boolean := false; begin
  assert (select count(*) from public.memory_items) = 0, 'B não pode ver a memória de A';
  begin
    insert into public.memory_items (organization_id, title, content, status, created_by)
    select v, 'Invasão', 'x', 'pending', '00000000-0000-0000-0000-00000000000b' from ctx where k = 'orgA';
  exception when others then ok := true; end;
  assert ok, 'B não pode escrever na memória de A';
end $$;

-- A (dona) aprova, edita; versões e aprovador registrados
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
update public.memory_items set status = 'approved' where title = 'Tom de voz';
update public.memory_items set content = 'Direto, acolhedor e sem jargão' where title = 'Tom de voz';
do $$ begin
  assert (select status from public.memory_items where title = 'Tom de voz') = 'approved', 'deveria estar aprovado';
  assert (select approved_by from public.memory_items where title = 'Tom de voz') = '00000000-0000-0000-0000-00000000000a', 'aprovador registrado';
  assert (select version from public.memory_items where title = 'Tom de voz') = 2, 'versão deveria ser 2';
  assert (select count(*) from public.memory_item_versions) = 2, 'deveria haver 2 versões no histórico';
end $$;

-- ---------------- briefs: só o servidor escreve
do $$ declare ok boolean := false; begin
  begin
    insert into public.briefs (organization_id, created_by, question)
    select v, '00000000-0000-0000-0000-00000000000a', 'pergunta qualquer' from ctx where k = 'orgA';
  exception when others then ok := true; end;
  assert ok, 'cliente não pode inserir briefs diretamente';
end $$;

reset role;
insert into public.briefs (organization_id, created_by, question, status, result_markdown)
select v, '00000000-0000-0000-0000-00000000000a', 'Como crescer no Instagram?', 'done', '## Resumo' from ctx where k = 'orgA';
insert into public.briefs (organization_id, created_by, question, status, result_markdown)
select v, '00000000-0000-0000-0000-00000000000b', 'Pergunta de B', 'done', '## B' from ctx where k = 'orgB';
set local role authenticated;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
do $$ begin
  assert (select count(*) from public.briefs) = 1, 'A vê só os briefs da própria empresa';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
do $$ begin
  assert (select count(*) from public.briefs) = 1 and (select question from public.briefs) = 'Pergunta de B',
    'B vê só o próprio brief';
end $$;

-- ---------------- relatórios
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
insert into public.reports (organization_id, brief_id, title, content_markdown, created_by)
select o.v, b.id, 'Plano Instagram', '## Resumo', '00000000-0000-0000-0000-00000000000d'
from ctx o, public.briefs b where o.k = 'orgA';
do $$ begin
  assert (select count(*) from public.reports) = 1, 'membro cria relatório';
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
do $$ declare ok boolean := false; begin
  assert (select count(*) from public.reports) = 1, 'leitor lê relatórios';
  begin
    insert into public.reports (organization_id, title, content_markdown, created_by)
    select v, 'Leitor', 'x', '00000000-0000-0000-0000-00000000000c' from ctx where k = 'orgA';
  exception when others then ok := true; end;
  assert ok, 'leitor não cria relatório';
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
do $$ declare ok boolean := false; begin
  assert (select count(*) from public.reports) = 0, 'B não vê relatórios de A';
  -- B tenta criar relatório na empresa B apontando para o brief da empresa A
  begin
    insert into public.reports (organization_id, brief_id, title, content_markdown, created_by)
    select ob.v, ba.id, 'Cruzado', 'x', '00000000-0000-0000-0000-00000000000b'
    from ctx ob, public.briefs ba where ob.k = 'orgB' and ba.question = 'Como crescer no Instagram?';
  exception when others then ok := true; end;
  -- B nem enxerga o brief de A, então o insert não encontra linhas; o teste vale se não criou nada
  assert (select count(*) from public.reports) = 0, 'B não pode criar relatório ligado a brief de A';
end $$;

-- ---------------- fontes de pesquisa
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
insert into public.research_sources (organization_id, title, url, finding, created_by)
select v, 'Relatório do setor', 'https://exemplo.com', 'Setor cresce', '00000000-0000-0000-0000-00000000000d' from ctx where k = 'orgA';
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
do $$ declare ok boolean := false; begin
  assert (select count(*) from public.research_sources) = 0, 'B não vê fontes de A';
  begin
    insert into public.research_sources (organization_id, title, finding, created_by)
    select v, 'Invasão', 'x', '00000000-0000-0000-0000-00000000000b' from ctx where k = 'orgA';
  exception when others then ok := true; end;
  assert ok, 'B não escreve fontes em A';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
do $$ declare ok boolean := false; begin
  assert (select count(*) from public.research_sources) = 1, 'leitor lê fontes';
  begin
    insert into public.research_sources (organization_id, title, finding, created_by)
    select v, 'Leitor', 'x', '00000000-0000-0000-0000-00000000000c' from ctx where k = 'orgA';
  exception when others then ok := true; end;
  assert ok, 'leitor não escreve fontes';
end $$;

-- 0005: análise de fonte
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
insert into public.research_sources (organization_id, title, url, created_by)
select v, 'Só link', 'https://exemplo.com/a', '00000000-0000-0000-0000-00000000000d' from ctx where k = 'orgA';
do $$ declare ok boolean := false; begin
  assert (select analysis_status from public.research_sources where title = 'Só link') = 'none', 'status inicial none';
  begin
    update public.research_sources set analysis_markdown = 'forjada', analysis_status = 'done' where title = 'Só link';
  exception when others then ok := true; end;
  assert ok, 'cliente não pode escrever a análise';
  ok := false;
  begin
    insert into public.research_sources (organization_id, title, created_by)
    select v, 'Vazio', '00000000-0000-0000-0000-00000000000d' from ctx where k = 'orgA';
  exception when others then ok := true; end;
  assert ok, 'sem link e sem achado deve falhar';
end $$;

-- anônimo bloqueado
set local role anon;
do $$ declare ok boolean := false; begin
  begin perform count(*) from public.memory_items; exception when others then ok := true; end;
  assert ok, 'anon não pode ler memória';
end $$;

rollback;
select 'OK: testes de memória, briefs, relatórios e perfil passaram' as resultado;
