-- Teste da migração 0007: o service_role (usado pelas Edge Functions) passa a gravar nas tabelas
-- sem ampliar o acesso de anon/authenticated. Roda após as migrações 0001–0007.
begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls; -- no Supabase real este papel já existe
  end if;
end $$;

-- simula o projeto novo: sem acesso nenhum do service_role
revoke all on all tables in schema public from service_role;
revoke usage on schema public from service_role;
do $$
begin
  if has_table_privilege('service_role', 'public.briefs', 'INSERT') then
    raise exception 'esperado: service_role sem acesso antes da 0007';
  end if;
end $$;

\ir ../migrations/0007_acesso_das_funcoes.sql

do $$
declare
  t text;
begin
  foreach t in array array['briefs', 'documents', 'research_sources', 'memory_items', 'reports', 'organizations'] loop
    if not has_table_privilege('service_role', 'public.' || t, 'INSERT')
       or not has_table_privilege('service_role', 'public.' || t, 'UPDATE')
       or not has_table_privilege('service_role', 'public.' || t, 'SELECT') then
      raise exception 'service_role sem acesso a %', t;
    end if;
  end loop;
  if not has_schema_privilege('service_role', 'public', 'USAGE') then
    raise exception 'service_role sem uso do schema public';
  end if;
  -- usuários continuam sem poder gravar onde só as funções gravam
  if has_table_privilege('authenticated', 'public.briefs', 'INSERT')
     or has_table_privilege('authenticated', 'public.briefs', 'UPDATE')
     or has_table_privilege('anon', 'public.briefs', 'SELECT')
     or has_column_privilege('authenticated', 'public.documents', 'extracted_text', 'UPDATE') then
    raise exception '0007 ampliou o acesso de usuários';
  end if;
end $$;

-- idempotente: rodar de novo não falha
\ir ../migrations/0007_acesso_das_funcoes.sql

select 'ok 04_acesso_funcoes' as resultado;
rollback;
