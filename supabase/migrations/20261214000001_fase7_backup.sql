-- Fase 7: backup e restauração. Rode UMA vez no SQL Editor.
--
--  * restore_backup(json): restaura um backup feito pelo app numa conta VAZIA (sem lançamentos
--    nem outros dados). Tudo ou nada: se qualquer conta restaurada não tiver o mesmo saldo do
--    arquivo, nada é gravado.
--  * db_usage(): tamanho das tabelas, para a tela "Uso e backup".

create function public.restore_backup(p_data jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid    uuid := auth.uid();
  t        text;
  v_rows   jsonb;
  v_count  jsonb := '{}'::jsonb;
  v_n      bigint;
  v_bad    text;
  v_tables text[] := array['settings', 'payment_methods', 'accounts', 'categories', 'transactions', 'entries', 'attachments', 'budgets',
                           'installments', 'securities', 'security_ops', 'quotes', 'distributions', 'net_worth_snapshots', 'assets', 'asset_events', 'goals'];
begin
  if v_uid is null then raise exception 'Entre no app para continuar.' using errcode = '28000'; end if;
  if p_data is null or p_data->>'app' is distinct from 'wt-financas' or (p_data->>'format')::int is distinct from 1 then
    raise exception 'Este arquivo não é um backup do WT finanças.';
  end if;
  foreach t in array v_tables loop
    if jsonb_typeof(p_data->'tables'->t) is distinct from 'array' then raise exception 'Backup incompleto: falta a tabela %.', t; end if;
  end loop;

  -- só em conta vazia: tudo, menos as configurações iniciais (contas, categorias, meios de pagamento), precisa estar sem dados
  foreach t in array array['transactions', 'entries', 'attachments', 'budgets', 'installments', 'securities', 'security_ops', 'quotes', 'distributions', 'net_worth_snapshots', 'assets', 'asset_events', 'goals'] loop
    execute format('select count(*) from public.%I where owner_id = $1', t) into v_n using v_uid;
    if v_n > 0 then raise exception 'Só dá para restaurar numa conta vazia. Já existem dados (%).', t; end if;
  end loop;

  -- tira as configurações iniciais criadas no primeiro acesso; o backup traz as suas
  delete from public.settings where owner_id = v_uid;
  delete from public.payment_methods where owner_id = v_uid;
  delete from public.accounts where owner_id = v_uid;
  delete from public.categories where owner_id = v_uid;

  foreach t in array v_tables loop
    select coalesce(jsonb_agg(e || jsonb_build_object('owner_id', v_uid)), '[]'::jsonb) into v_rows from jsonb_array_elements(p_data->'tables'->t) e;
    if t = 'categories' then
      -- categorias-mãe primeiro
      insert into public.categories select * from jsonb_populate_recordset(null::public.categories, (select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements(v_rows) e where e->>'parent_id' is null));
      insert into public.categories select * from jsonb_populate_recordset(null::public.categories, (select coalesce(jsonb_agg(e), '[]') from jsonb_array_elements(v_rows) e where e->>'parent_id' is not null));
    elsif t = 'security_ops' then
      insert into public.security_ops overriding system value select * from jsonb_populate_recordset(null::public.security_ops, v_rows);
      perform setval(pg_get_serial_sequence('public.security_ops', 'seq'), coalesce((select max(seq) from public.security_ops), 0) + 1, false);
    else
      execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I, $1)', t, t) using v_rows;
    end if;
    execute format('select count(*) from public.%I where owner_id = $1', t) into v_n using v_uid;
    if v_n <> jsonb_array_length(p_data->'tables'->t) then raise exception 'Linhas restauradas de % não batem com o arquivo.', t; end if;
    v_count := v_count || jsonb_build_object(t, v_n);
  end loop;

  -- conferência: cada conta precisa ter o mesmo saldo que tinha quando o backup foi feito
  select string_agg(a.name, ', ') into v_bad
    from public.account_balances a
    where a.owner_id = v_uid
      and a.balance <> coalesce((p_data->'checks'->'balances'->>(a.account_id::text))::numeric, a.balance + 1);
  if v_bad is not null then raise exception 'Os saldos não batem com o backup nas contas: %. Nada foi restaurado.', v_bad; end if;

  return jsonb_build_object('restored', v_count);
end;
$$;
revoke all on function public.restore_backup(jsonb) from public, anon;
grant execute on function public.restore_backup(jsonb) to authenticated;

create function public.db_usage()
returns table (table_name text, row_count bigint, bytes bigint)
language plpgsql
set search_path = public
as $$
declare t text;
begin
  foreach t in array array['settings', 'payment_methods', 'accounts', 'categories', 'transactions', 'entries', 'attachments', 'budgets',
                           'installments', 'securities', 'security_ops', 'quotes', 'distributions', 'net_worth_snapshots', 'assets', 'asset_events', 'goals'] loop
    table_name := t;
    execute format('select count(*) from public.%I', t) into row_count;
    bytes := pg_total_relation_size(format('public.%I', t)::regclass);
    return next;
  end loop;
end;
$$;
revoke all on function public.db_usage() from public, anon;
grant execute on function public.db_usage() to authenticated;
