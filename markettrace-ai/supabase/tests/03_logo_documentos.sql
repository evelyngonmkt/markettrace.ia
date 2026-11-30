-- Testes da 0006: logomarca, documentos e políticas do Storage. Transacional (ROLLBACK no fim).
-- Local: psql -v ON_ERROR_STOP=1 -f tests/00_local_auth_stub.sql -f tests/00b_local_storage_stub.sql \
--   -f migrations/0001...0006 -f tests/03_logo_documentos.sql
begin;
create temp table ctx (k text primary key, v uuid);
grant all on ctx to anon, authenticated;
create temp table res (k text primary key, v text);
grant all on res to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', 'a@teste.com', '{"full_name":"Ana"}'),
  ('00000000-0000-0000-0000-00000000000b', 'b@teste.com', '{"full_name":"Beto"}'),
  ('00000000-0000-0000-0000-00000000000c', 'c@teste.com', '{}'),
  ('00000000-0000-0000-0000-00000000000d', 'd@teste.com', '{}');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
insert into ctx select 'orgA', public.create_organization('Empresa A');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true);
insert into ctx select 'orgB', public.create_organization('Empresa B');
reset role;
insert into public.organization_members (organization_id, user_id, role)
select v, '00000000-0000-0000-0000-00000000000c', 'viewer' from ctx where k = 'orgA';
insert into public.organization_members (organization_id, user_id, role)
select v, '00000000-0000-0000-0000-00000000000d', 'member' from ctx where k = 'orgA';

-- helper: tenta rodar um comando como usuário e grava 'ok' ou 'negado'
create or replace function pg_temp.try(p_key text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
  insert into res values (p_key, 'ok') on conflict (k) do update set v = 'ok';
exception when others then
  insert into res values (p_key, 'negado: ' || sqlerrm) on conflict (k) do update set v = 'negado: ' || sqlerrm;
end $$;
grant execute on function pg_temp.try(text, text) to authenticated;

-- ---------------------------------------------------- logomarca
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true);
select pg_temp.try('logo_dono', format($q$update public.organizations set logo_path = '%s/logo.png' where id = '%s'$q$,
  (select v from ctx where k='orgA'), (select v from ctx where k='orgA')));
select pg_temp.try('logo_de_outra_empresa', format($q$update public.organizations set logo_path = '%s/logo.png' where id = '%s'$q$,
  (select v from ctx where k='orgB'), (select v from ctx where k='orgA')));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
select pg_temp.try('logo_membro', format($q$update public.organizations set logo_path = '%s/x.png' where id = '%s'$q$,
  (select v from ctx where k='orgA'), (select v from ctx where k='orgA')));
reset role;
do $$ begin
  assert (select v from res where k='logo_dono') = 'ok', 'dono deveria definir a logo';
  assert (select v from res where k='logo_de_outra_empresa') like 'negado%', 'logo apontando para outra empresa deveria falhar';
  assert (select logo_path from public.organizations where id = (select v from ctx where k='orgA'))
    = (select v from ctx where k='orgA') || '/logo.png', 'logo do dono deveria estar salva (membro não pode trocar)';
end $$;

-- ---------------------------------------------------- documentos
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true); -- membro
select pg_temp.try('doc_membro', format($q$insert into public.documents (organization_id, kind, name, mime_type, size_bytes, storage_path, created_by)
  values ('%1$s','reference','plano.pdf','application/pdf',1000,'%1$s/d1-plano.pdf','00000000-0000-0000-0000-00000000000d')$q$,
  (select v from ctx where k='orgA')));
select pg_temp.try('doc_manual_membro', format($q$insert into public.documents (organization_id, kind, name, mime_type, size_bytes, storage_path, created_by)
  values ('%1$s','brand_manual','manual.pdf','application/pdf',1000,'%1$s/d2-manual.pdf','00000000-0000-0000-0000-00000000000d')$q$,
  (select v from ctx where k='orgA')));
select pg_temp.try('doc_caminho_de_outra', format($q$insert into public.documents (organization_id, kind, name, mime_type, size_bytes, storage_path, created_by)
  values ('%s','reference','x.pdf','application/pdf',1000,'%s/d3-x.pdf','00000000-0000-0000-0000-00000000000d')$q$,
  (select v from ctx where k='orgA'), (select v from ctx where k='orgB')));
select pg_temp.try('doc_grande', format($q$insert into public.documents (organization_id, kind, name, mime_type, size_bytes, storage_path, created_by)
  values ('%1$s','reference','g.pdf','application/pdf',99999999,'%1$s/d4-g.pdf','00000000-0000-0000-0000-00000000000d')$q$,
  (select v from ctx where k='orgA')));
select pg_temp.try('doc_escreve_texto', format($q$insert into public.documents (organization_id, kind, name, mime_type, size_bytes, storage_path, created_by, extracted_text)
  values ('%1$s','reference','f.pdf','application/pdf',10,'%1$s/d5-f.pdf','00000000-0000-0000-0000-00000000000d','forjado')$q$,
  (select v from ctx where k='orgA')));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true); -- leitor
select pg_temp.try('doc_leitor', format($q$insert into public.documents (organization_id, kind, name, mime_type, size_bytes, storage_path, created_by)
  values ('%1$s','reference','l.pdf','application/pdf',10,'%1$s/d6-l.pdf','00000000-0000-0000-0000-00000000000c')$q$,
  (select v from ctx where k='orgA')));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true); -- dono
select pg_temp.try('doc_manual_dono', format($q$insert into public.documents (organization_id, kind, name, mime_type, size_bytes, storage_path, created_by)
  values ('%1$s','brand_manual','manual.pdf','application/pdf',2000,'%1$s/m1-manual.pdf','00000000-0000-0000-0000-00000000000a')$q$,
  (select v from ctx where k='orgA')));
select pg_temp.try('doc_atualiza_status', $q$update public.documents set extraction_status = 'done' where name = 'plano.pdf'$q$);
select pg_temp.try('doc_atualiza_uso', $q$update public.documents set use_in_ai = false where name = 'manual.pdf'$q$);
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true); -- outra empresa
select pg_temp.try('doc_ve_outra', $q$select 1$q$);
do $$ begin
  assert (select count(*) from public.documents) = 0, 'empresa B não deveria ver documentos da A';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true);
do $$ begin
  assert (select count(*) from public.documents) = 2, 'leitor deveria ver os 2 documentos da empresa';
end $$;
reset role;
do $$ begin
  assert (select v from res where k='doc_membro') = 'ok', 'membro deveria anexar documento';
  assert (select v from res where k='doc_manual_membro') like 'negado%', 'membro não anexa manual da marca';
  assert (select v from res where k='doc_caminho_de_outra') like 'negado%', 'caminho de outra empresa deveria falhar';
  assert (select v from res where k='doc_grande') like 'negado%', 'arquivo acima de 10 MB deveria falhar';
  assert (select v from res where k='doc_escreve_texto') like 'negado%', 'cliente não escreve texto extraído';
  assert (select v from res where k='doc_leitor') like 'negado%', 'leitor não anexa';
  assert (select v from res where k='doc_manual_dono') = 'ok', 'dono anexa manual da marca';
  assert (select v from res where k='doc_atualiza_status') like 'negado%', 'cliente não altera status de extração';
  assert (select v from res where k='doc_atualiza_uso') = 'ok', 'dono altera use_in_ai';
  assert (select extraction_status from public.documents where name='plano.pdf') = 'pending', 'status continua pendente';
  assert (select use_in_ai from public.documents where name='manual.pdf') = false, 'use_in_ai mudou';
end $$;

-- ---------------------------------------------------- Storage (políticas)
insert into storage.buckets (id, name) values ('outro', 'outro') on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true); -- membro A
select pg_temp.try('st_doc_membro', format($q$insert into storage.objects (bucket_id, name) values ('org-documents','%s/s1.pdf')$q$, (select v from ctx where k='orgA')));
select pg_temp.try('st_doc_outra', format($q$insert into storage.objects (bucket_id, name) values ('org-documents','%s/s2.pdf')$q$, (select v from ctx where k='orgB')));
select pg_temp.try('st_doc_malformado', $q$insert into storage.objects (bucket_id, name) values ('org-documents','nao-e-uuid/s3.pdf')$q$);
select pg_temp.try('st_logo_membro', format($q$insert into storage.objects (bucket_id, name) values ('org-logos','%s/logo.png')$q$, (select v from ctx where k='orgA')));
select pg_temp.try('st_outro_bucket', format($q$insert into storage.objects (bucket_id, name) values ('outro','%s/x')$q$, (select v from ctx where k='orgA')));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true); -- leitor A
select pg_temp.try('st_doc_leitor', format($q$insert into storage.objects (bucket_id, name) values ('org-documents','%s/s4.pdf')$q$, (select v from ctx where k='orgA')));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', true); -- dono A
select pg_temp.try('st_logo_dono', format($q$insert into storage.objects (bucket_id, name) values ('org-logos','%s/logo.png')$q$, (select v from ctx where k='orgA')));
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', true); -- dono B
do $$ begin
  assert (select count(*) from storage.objects where bucket_id in ('org-documents','org-logos')) = 0, 'B não deveria ver arquivos da A';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000c', true); -- leitor A lê
do $$ begin
  assert (select count(*) from storage.objects where bucket_id = 'org-documents') = 1, 'leitor A deveria ver o arquivo enviado pelo membro';
end $$;
-- apagar arquivo com linha existente em documents é negado; órfão é permitido
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000d', true);
insert into storage.objects (bucket_id, name) select 'org-documents', storage_path from public.documents where name = 'plano.pdf';
select pg_temp.try('st_del_com_linha', format($q$delete from storage.objects where name = '%s/d1-plano.pdf'$q$, (select v from ctx where k='orgA')));
select pg_temp.try('st_del_orfao', format($q$delete from storage.objects where name = '%s/s1.pdf'$q$, (select v from ctx where k='orgA')));
reset role;
do $$ begin
  assert (select v from res where k='st_doc_membro') = 'ok', 'membro envia documento para a própria empresa';
  assert (select v from res where k='st_doc_outra') like 'negado%', 'envio para pasta de outra empresa deveria falhar';
  assert (select v from res where k='st_doc_malformado') like 'negado%', 'caminho sem uuid deveria falhar';
  assert (select v from res where k='st_logo_membro') like 'negado%', 'membro não envia logo';
  assert (select v from res where k='st_outro_bucket') like 'negado%', 'outro bucket não tem política';
  assert (select v from res where k='st_doc_leitor') like 'negado%', 'leitor não envia documento';
  assert (select v from res where k='st_logo_dono') = 'ok', 'dono envia logo';
  assert exists (select 1 from storage.objects where name like '%/d1-plano.pdf'), 'arquivo com linha em documents deve continuar';
  assert not exists (select 1 from storage.objects where name like '%/s1.pdf'), 'arquivo órfão deveria ser apagado';
end $$;

-- anon bloqueado
set local role anon;
do $$ begin
  begin perform 1 from public.documents; assert false, 'anon não deveria ler documents';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
rollback;
select 'OK 03_logo_documentos' as resultado;
