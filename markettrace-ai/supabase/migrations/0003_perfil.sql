-- 0003: corrige "Não foi possível salvar o perfil".
-- Contas criadas antes do gatilho de perfil (ou com falha nele) ficavam sem linha em public.profiles,
-- e o UPDATE não alterava nada. Aqui: (1) cria os perfis que faltam; (2) salva o perfil por uma
-- função que cria a linha se ela não existir.
-- Aplicar somente no projeto Supabase da MarketTrace AI.

insert into public.profiles (id, full_name, email)
select u.id, nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''), u.email
from auth.users u
on conflict (id) do nothing;

update public.profiles p
set email = u.email
from auth.users u
where u.id = p.id and p.email is null;

create function public.save_profile(p_full_name text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Não autenticado' using errcode = '28000';
  end if;
  insert into public.profiles (id, full_name, email)
  select u.id, nullif(btrim(p_full_name), ''), u.email
  from auth.users u
  where u.id = auth.uid()
  on conflict (id) do update set full_name = excluded.full_name;
end;
$$;

revoke all on function public.save_profile(text) from public, anon;
grant execute on function public.save_profile(text) to authenticated;
