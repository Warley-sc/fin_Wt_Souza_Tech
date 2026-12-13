-- Fase 8: revisão de segurança. Rode UMA vez no SQL Editor. Não muda nenhum dado.
--
-- Achados da auditoria automática:
--  * as "views" (listas calculadas) ficaram com permissões de escrita herdadas do padrão do Supabase;
--    elas só precisam de leitura. A escrita já era barrada pelas tabelas, aqui fica barrada também na view;
--  * a função interna de checagem das metas podia ser chamada por quem não está logado
--    (só serve como gatilho, sem efeito, mas não precisa ficar aberta).

do $$
declare v record;
begin
  for v in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'v' loop
    execute format('revoke all on public.%I from public, anon, authenticated', v.relname);
    execute format('grant select on public.%I to authenticated', v.relname);
  end loop;
end $$;

revoke all on function public.goals_check() from public, anon, authenticated;
