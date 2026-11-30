-- 0007: garante que as Edge Functions consigam gravar no banco.
-- As funções (run-brief, analyze-source, extract-document) gravam com a chave de serviço (service_role).
-- Em projetos Supabase novos, tabelas criadas pelo SQL Editor podem não conceder acesso ao service_role;
-- sem isto, a análise "conclui" sem salvar, o documento fica "Aguardando leitura" e a Inteligência falha.
-- É seguro rodar mais de uma vez. service_role é uma chave só de servidor: nunca vai ao navegador.
-- Não altera nenhuma permissão de usuários (anon/authenticated) nem as políticas de RLS.

grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
