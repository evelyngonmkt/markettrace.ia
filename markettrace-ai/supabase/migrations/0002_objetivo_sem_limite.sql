-- 0002: remove o limite de 500 caracteres do objetivo principal da empresa.
-- O contexto detalhado da empresa alimenta as análises, então não deve ser truncado.
-- Aplicar somente no projeto Supabase da MarketTrace AI (nunca no projeto do MarketTrace original).

alter table public.organizations
  drop constraint if exists organizations_main_goal_check;
