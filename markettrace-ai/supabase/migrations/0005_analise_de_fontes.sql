-- 0005: análise de fontes por IA.
-- O cliente registra um link; a Edge Function `analyze-source` lê a página e grava a análise.
-- Só a função escreve nas colunas de análise (o cliente não tem permissão de UPDATE nelas).
-- Aplicar somente no projeto Supabase da MarketTrace AI.

create type public.analysis_status as enum ('none', 'running', 'done', 'error');

alter table public.research_sources
  add column analysis_status public.analysis_status not null default 'none',
  add column analysis_markdown text,
  add column analysis_error text,
  add column analysis_model text,
  add column analyzed_at timestamptz;

-- o achado em texto passa a ser opcional quando há um link para a IA analisar
alter table public.research_sources alter column finding drop not null;
alter table public.research_sources drop constraint if exists research_sources_finding_check;
alter table public.research_sources
  add constraint research_sources_finding_check
  check (finding is null or char_length(btrim(finding)) >= 1);
alter table public.research_sources
  add constraint research_sources_has_content
  check (url is not null or finding is not null);

-- leitura continua liberada para os membros; colunas novas entram no SELECT de tabela inteira já concedido
