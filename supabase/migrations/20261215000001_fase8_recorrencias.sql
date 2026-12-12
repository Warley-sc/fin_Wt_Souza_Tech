-- Fase 8 (parte 1): recorrências (contas fixas que se repetem). Rode UMA vez no SQL Editor.
--
-- Como funciona, sem agendador:
--  * você cadastra a recorrência (aluguel, internet, salário...) com a primeira data;
--  * ao abrir o Painel, o app pede para o banco criar os lançamentos PENDENTES dos próximos 35 dias;
--  * cada lançamento criado vira "a pagar" ou "a receber" no calendário; você marca como pago quando acontecer;
--  * cada ocorrência é criada uma única vez, mesmo se abrir o app várias vezes ou em dois aparelhos.
-- Alterar o valor vale para as próximas ocorrências; as já criadas ficam como estão.
-- Esta atualização também inclui as recorrências no backup (backups antigos continuam valendo).

create table public.recurrences (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment     public.environment not null,
  kind            text not null check (kind in ('receita', 'despesa')),
  description     text not null check (length(btrim(description)) between 1 and 120),
  amount          numeric(18, 2) not null check (amount > 0),
  account_id      uuid not null,
  category_id     uuid,
  frequency       text not null check (frequency in ('semanal', 'mensal', 'anual')),
  start_on        date not null,
  end_on          date,
  generated_count integer not null default 0 check (generated_count >= 0),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  check (end_on is null or end_on >= start_on),
  foreign key (account_id, owner_id, environment) references public.accounts (id, owner_id, environment),
  foreign key (category_id, owner_id, environment) references public.categories (id, owner_id, environment)
);
create index recurrences_env on public.recurrences (environment, active);

alter table public.recurrences enable row level security;
alter table public.recurrences force row level security;
create policy recurrences_owner on public.recurrences
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.recurrences from public, anon, authenticated;
grant select, insert, delete on public.recurrences to authenticated;
-- dá para mudar descrição, valor, conta, categoria, fim e se está ativa; a frequência e o início não mudam
grant update (description, amount, account_id, category_id, end_on, active, generated_count) on public.recurrences to authenticated;

-- data da n-ésima ocorrência (n começa em 0). Mês curto: dia 31 vira o último dia do mês, sem acumular erro.
create function public.recurrence_date(p_start date, p_frequency text, p_n int)
returns date
language sql
immutable
set search_path = public
as $$
  select case p_frequency
    when 'semanal' then p_start + p_n * 7
    when 'mensal'  then (p_start + make_interval(months => p_n))::date
    else                (p_start + make_interval(years => p_n))::date
  end
$$;

-- cria os lançamentos pendentes que faltam, até hoje + p_horizon_days. Devolve quantos criou.
create function public.generate_recurrences(p_horizon_days int default 35)
returns int
language plpgsql
set search_path = public
as $$
declare
  r       record;
  v_limit date := (now() at time zone 'America/Sao_Paulo')::date + least(greatest(coalesce(p_horizon_days, 35), 0), 120);
  v_date  date;
  v_n     int;
  v_made  int := 0;
  v_loops int;
begin
  if auth.uid() is null then raise exception 'Entre no app para continuar.' using errcode = '28000'; end if;
  for r in select * from public.recurrences where active order by created_at for update loop
    v_n := r.generated_count;
    v_loops := 0;
    loop
      v_date := public.recurrence_date(r.start_on, r.frequency, v_n);
      exit when v_date > v_limit or (r.end_on is not null and v_date > r.end_on) or v_loops >= 400;
      perform public.save_transaction(
        p_environment => r.environment, p_kind => r.kind, p_description => r.description, p_occurred_on => v_date, p_amount => r.amount,
        p_account_id => r.account_id, p_category_id => r.category_id, p_status => 'pendente', p_due_on => v_date, p_notes => 'Gerado pela recorrência');
      v_n := v_n + 1; v_loops := v_loops + 1; v_made := v_made + 1;
    end loop;
    if v_n <> r.generated_count then update public.recurrences set generated_count = v_n where id = r.id; end if;
  end loop;
  return v_made;
end;
$$;

create function public.save_recurrence(
  p_environment public.environment,
  p_kind        text,
  p_description text,
  p_amount      numeric,
  p_account_id  uuid,
  p_category_id uuid,
  p_frequency   text,
  p_start_on    date,
  p_end_on      date default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id    uuid;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
  v_n     int := 0;
begin
  if p_start_on is null then raise exception 'Informe a primeira data.'; end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  if not exists (select 1 from public.accounts where id = p_account_id and environment = p_environment and kind in ('banco', 'poupanca', 'carteira', 'caixa')) then
    raise exception 'Escolha uma conta ou carteira do mesmo ambiente (PF ou PJ).';
  end if;
  -- datas que já passaram não viram lançamentos atrasados: a série começa na primeira data de hoje em diante
  while public.recurrence_date(p_start_on, p_frequency, v_n) < v_today and v_n < 2000 loop v_n := v_n + 1; end loop;
  insert into public.recurrences (environment, kind, description, amount, account_id, category_id, frequency, start_on, end_on, generated_count)
  values (p_environment, p_kind, btrim(p_description), round(p_amount, 2), p_account_id, p_category_id, p_frequency, p_start_on, p_end_on, v_n)
  returning id into v_id;
  perform public.generate_recurrences();
  return v_id;
end;
$$;

revoke all on function public.recurrence_date(date, text, int) from public, anon;
revoke all on function public.generate_recurrences(int) from public, anon;
revoke all on function public.save_recurrence(public.environment, text, text, numeric, uuid, uuid, text, date, date) from public, anon;
grant execute on function public.recurrence_date(date, text, int) to authenticated;
grant execute on function public.generate_recurrences(int) to authenticated;
grant execute on function public.save_recurrence(public.environment, text, text, numeric, uuid, uuid, text, date, date) to authenticated;

-- backup e uso do banco passam a incluir as recorrências
create or replace function public.restore_backup(p_data jsonb)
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
                           'installments', 'securities', 'security_ops', 'quotes', 'distributions', 'net_worth_snapshots', 'assets', 'asset_events', 'goals', 'recurrences'];
begin
  if v_uid is null then raise exception 'Entre no app para continuar.' using errcode = '28000'; end if;
  if p_data is null or p_data->>'app' is distinct from 'wt-financas' or (p_data->>'format')::int is distinct from 1 then
    raise exception 'Este arquivo não é um backup do WT finanças.';
  end if;
  foreach t in array v_tables loop
    if jsonb_typeof(p_data->'tables'->t) is distinct from 'array' and t <> 'recurrences' then raise exception 'Backup incompleto: falta a tabela %.', t; end if;
  end loop;

  -- só em conta vazia: tudo, menos as configurações iniciais (contas, categorias, meios de pagamento), precisa estar sem dados
  foreach t in array array['transactions', 'entries', 'attachments', 'budgets', 'installments', 'securities', 'security_ops', 'quotes', 'distributions', 'net_worth_snapshots', 'assets', 'asset_events', 'goals', 'recurrences'] loop
    execute format('select count(*) from public.%I where owner_id = $1', t) into v_n using v_uid;
    if v_n > 0 then raise exception 'Só dá para restaurar numa conta vazia. Já existem dados (%).', t; end if;
  end loop;

  -- tira as configurações iniciais criadas no primeiro acesso; o backup traz as suas
  delete from public.settings where owner_id = v_uid;
  delete from public.payment_methods where owner_id = v_uid;
  delete from public.accounts where owner_id = v_uid;
  delete from public.categories where owner_id = v_uid;

  foreach t in array v_tables loop
    select coalesce(jsonb_agg(e || jsonb_build_object('owner_id', v_uid)), '[]'::jsonb) into v_rows from jsonb_array_elements(coalesce(p_data->'tables'->t, '[]'::jsonb)) e;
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
    if v_n <> jsonb_array_length(coalesce(p_data->'tables'->t, '[]'::jsonb)) then raise exception 'Linhas restauradas de % não batem com o arquivo.', t; end if;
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

drop function public.db_usage();
create function public.db_usage()
returns table (table_name text, row_count bigint, bytes bigint)
language plpgsql
set search_path = public
as $$
declare t text;
begin
  foreach t in array array['settings', 'payment_methods', 'accounts', 'categories', 'transactions', 'entries', 'attachments', 'budgets',
                           'installments', 'securities', 'security_ops', 'quotes', 'distributions', 'net_worth_snapshots', 'assets', 'asset_events', 'goals', 'recurrences'] loop
    table_name := t;
    execute format('select count(*) from public.%I', t) into row_count;
    bytes := pg_total_relation_size(format('public.%I', t)::regclass);
    return next;
  end loop;
end;
$$;
revoke all on function public.db_usage() from public, anon;
grant execute on function public.db_usage() to authenticated;

revoke all on function public.db_usage() from public, anon;
grant execute on function public.db_usage() to authenticated;
