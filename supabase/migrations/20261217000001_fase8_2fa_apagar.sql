-- Fase 8: autenticação em dois passos (2FA) valendo no banco, e "Apagar tudo". Rode UMA vez no SQL Editor.
--
-- 2FA:
--  * quem ativou o 2FA (código do app autenticador) só acessa os dados depois de digitar o código;
--    sem isso, nem a senha sozinha abre os dados, nem pela API direta;
--  * quem NÃO ativou o 2FA não muda nada;
--  * vale para todas as tabelas do app e para o armazenamento dos comprovantes.
--  * Se um dia perder o celular do autenticador: Supabase > Authentication > Users > seu usuário > remover o fator.
--  * Tabelas criadas no futuro precisam repetir a regra "mfa_required" (o app avisa nos testes).
--
-- Apagar tudo: apaga todos os dados do app (PF e CNPJ). O login continua e o app recria as contas e categorias iniciais.

create function public.mfa_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select auth.jwt() ->> 'aal'), 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = (select auth.uid()) and f.status = 'verified')
$$;
revoke all on function public.mfa_ok() from public, anon;
grant execute on function public.mfa_ok() to authenticated;

do $$
declare t record;
begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' loop
    execute format('drop policy if exists mfa_required on public.%I', t.relname);
    execute format('create policy mfa_required on public.%I as restrictive to authenticated using ((select public.mfa_ok())) with check ((select public.mfa_ok()))', t.relname);
  end loop;
end $$;

drop policy if exists mfa_required_receipts on storage.objects;
create policy mfa_required_receipts on storage.objects as restrictive to authenticated
  using (bucket_id <> 'receipts' or (select public.mfa_ok())) with check (bucket_id <> 'receipts' or (select public.mfa_ok()));

create function public.wipe_my_data(p_confirm text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Entre no app para continuar.' using errcode = '28000'; end if;
  if not public.mfa_ok() then raise exception 'Digite o código do autenticador para continuar.'; end if;
  if p_confirm is distinct from 'APAGAR TUDO' then raise exception 'Para apagar, digite exatamente APAGAR TUDO.'; end if;

  -- dependentes primeiro, para as proteções dos lançamentos não bloquearem
  delete from public.installments where owner_id = v_uid;
  delete from public.distributions where owner_id = v_uid;
  delete from public.asset_events where owner_id = v_uid;
  delete from public.assets where owner_id = v_uid;
  delete from public.goals where owner_id = v_uid;
  delete from public.recurrences where owner_id = v_uid;
  delete from public.budgets where owner_id = v_uid;
  delete from public.security_ops where owner_id = v_uid;
  delete from public.quotes where owner_id = v_uid;
  delete from public.securities where owner_id = v_uid;
  delete from public.net_worth_snapshots where owner_id = v_uid;
  delete from public.attachments where owner_id = v_uid;
  delete from public.transactions where owner_id = v_uid;   -- as partidas saem junto
  delete from public.entries where owner_id = v_uid;
  delete from public.accounts where owner_id = v_uid;
  delete from public.categories where owner_id = v_uid;
  delete from public.payment_methods where owner_id = v_uid;
  -- as contas e categorias iniciais voltam quando o app chama bootstrap_user() logo depois (ele precisa rodar como você, não como dono do banco)
end;
$$;
revoke all on function public.wipe_my_data(text) from public, anon;
grant execute on function public.wipe_my_data(text) to authenticated;
