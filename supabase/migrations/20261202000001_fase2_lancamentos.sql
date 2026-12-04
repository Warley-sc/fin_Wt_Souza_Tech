-- =====================================================================
-- WT finanças · Fase 2 (parte 1) · Lançamentos e painel
-- Rode este arquivo UMA vez no SQL Editor do Supabase, depois dos dois da fase 1.
--
-- O que ele faz:
--   * saldos passam a contar só o que já foi pago/recebido
--   * funções que gravam tudo ou nada: save_transaction, save_transfer,
--     delete_transaction, mark_paid
--   * visão transaction_list (a lista de lançamentos) e função report_rows
--     (totais por mês e categoria, calculados no banco)
--   * conta interna "Transferências" em PF e PJ
-- Segurança: tudo roda com as suas permissões (RLS continua valendo);
-- "anon" não executa nada.
-- =====================================================================

-- ---------- contas internas (agora com "Transferências") ----------

create or replace function public.bootstrap_user()
returns void
language plpgsql
set search_path = public
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Entre no app para continuar.' using errcode = '28000';
  end if;

  insert into public.settings default values on conflict (owner_id) do nothing;

  if not exists (select 1 from public.payment_methods) then
    insert into public.payment_methods (name, class) values
      ('PIX', 'pix'), ('Débito', 'debito'), ('Crédito', 'credito'), ('Boleto', 'boleto'),
      ('Dinheiro', 'dinheiro'), ('Transferência', 'transferencia'), ('Outro', 'outro');
  end if;

  if not exists (select 1 from public.accounts where kind <> 'interna') then
    insert into public.accounts (environment, name, kind) values
      ('PF', 'Conta corrente',      'banco'),
      ('PF', 'Poupança',            'poupanca'),
      ('PF', 'Carteira (dinheiro)', 'carteira'),
      ('PJ', 'Conta do negócio',    'banco'),
      ('PJ', 'Caixa (dinheiro)',    'caixa');
  end if;

  -- contas internas do livro-razão (não aparecem como saldo)
  insert into public.accounts (environment, name, kind)
  select e, n, 'interna'
  from unnest(array['PF', 'PJ']::public.environment[]) as e,
       unnest(array['Receitas', 'Despesas', 'Ajuste de saldo', 'Transferências']) as n
  on conflict (owner_id, environment, name) do nothing;

  if not exists (select 1 from public.categories) then
    insert into public.categories (environment, name, kind)
    select 'PF', n, 'despesa' from unnest(array['Alimentação', 'Transporte', 'Moradia', 'Saúde', 'Lazer', 'Educação', 'Compras', 'Assinaturas', 'Outros']) as n;
    insert into public.categories (environment, name, kind)
    select 'PF', n, 'receita' from unnest(array['Salário', 'Freelance', 'Vendas', 'Rendimentos', 'Presentes', 'Outros']) as n;
    insert into public.categories (environment, name, kind)
    select 'PJ', n, 'despesa' from unnest(array['Equipamentos', 'Hospedagem', 'Assinaturas', 'Educação', 'Transporte', 'Outros']) as n;
    insert into public.categories (environment, name, kind)
    select 'PJ', n, 'receita' from unnest(array['Freelance', 'Vendas', 'Rendimentos', 'Outros']) as n;

    insert into public.categories (environment, name, kind, parent_id)
    select 'PF', s, 'despesa', p.id
    from (values
      ('Alimentação', array['Mercado', 'Restaurante', 'Lanche', 'Delivery']),
      ('Transporte',  array['Combustível', 'Aplicativo', 'Manutenção', 'Transporte público']),
      ('Moradia',     array['Aluguel', 'Energia', 'Água', 'Internet'])
    ) as v (parent, subs)
    cross join lateral unnest(v.subs) as s
    join public.categories p
      on p.environment = 'PF' and p.kind = 'despesa' and p.parent_id is null and p.name = v.parent;
  end if;
end;
$$;

-- ---------- saldos: só o que já foi pago ou recebido ----------

create or replace view public.account_balances
with (security_invoker = true) as
select a.id as account_id,
       a.owner_id,
       a.environment,
       a.name,
       a.kind,
       coalesce(sum(e.amount) filter (where t.status = 'pago'), 0)::numeric(18, 2) as balance
from public.accounts a
left join public.entries e on e.account_id = a.id
left join public.transactions t on t.id = e.transaction_id
group by a.id;

-- ---------- apoio ----------

create function public.internal_account(p_environment public.environment, p_name text)
returns uuid
language sql
stable
set search_path = public
as $$
  select id from public.accounts
  where environment = p_environment and kind = 'interna' and name = p_name
    and owner_id = (select auth.uid());
$$;

create function public.today_br()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'America/Sao_Paulo')::date; $$;

-- ---------- receita e despesa ----------
-- Receita: conta +valor, "Receitas" -valor.   Despesa: conta -valor, "Despesas" +valor.
-- A categoria fica na partida da conta interna.

create function public.save_transaction(
  p_environment       public.environment,
  p_kind              text,
  p_description       text,
  p_occurred_on       date,
  p_amount            numeric,
  p_account_id        uuid,
  p_category_id       uuid default null,
  p_payment_method_id uuid default null,
  p_status            text default 'pago',
  p_due_on            date default null,
  p_notes             text default null,
  p_id                uuid default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id       uuid := coalesce(p_id, gen_random_uuid());
  v_amount   numeric(18, 2) := round(coalesce(p_amount, 0), 2);
  v_acc_kind text;
  v_cat_kind text;
  v_internal uuid;
  v_settled  date;
begin
  if p_kind not in ('receita', 'despesa') then
    raise exception 'Tipo de lançamento inválido.';
  end if;
  if v_amount <= 0 then
    raise exception 'Informe um valor maior que zero.';
  end if;
  if p_status not in ('pendente', 'pago') then
    raise exception 'Situação inválida.';
  end if;
  if p_occurred_on is null then
    raise exception 'Informe a data.';
  end if;

  select kind into v_acc_kind from public.accounts where id = p_account_id and environment = p_environment;
  if v_acc_kind is null or v_acc_kind = 'interna' then
    raise exception 'Escolha uma conta deste ambiente (PF ou PJ).';
  end if;

  if p_category_id is not null then
    select kind into v_cat_kind from public.categories where id = p_category_id and environment = p_environment;
    if v_cat_kind is distinct from p_kind then
      raise exception 'A categoria não combina com o tipo do lançamento ou com o ambiente.';
    end if;
  end if;

  v_internal := public.internal_account(p_environment, case when p_kind = 'receita' then 'Receitas' else 'Despesas' end);
  if v_internal is null then
    raise exception 'Contas internas não encontradas. Entre no app novamente.';
  end if;

  if p_id is null then
    v_settled := case when p_status = 'pago' then p_occurred_on end;
    insert into public.transactions (id, environment, kind, description, occurred_on, due_on, settled_on, status, payment_method_id, notes)
    values (v_id, p_environment, p_kind, btrim(p_description), p_occurred_on, p_due_on, v_settled, p_status, p_payment_method_id, nullif(btrim(p_notes), ''));
  else
    select case when p_status = 'pago' then coalesce(settled_on, p_occurred_on) end
      into v_settled
      from public.transactions where id = p_id and kind in ('receita', 'despesa');
    if not found then
      raise exception 'Lançamento não encontrado.';
    end if;
    delete from public.entries where transaction_id = p_id;
    update public.transactions
       set environment = p_environment, kind = p_kind, description = btrim(p_description),
           occurred_on = p_occurred_on, due_on = p_due_on, settled_on = v_settled, status = p_status,
           payment_method_id = p_payment_method_id, notes = nullif(btrim(p_notes), '')
     where id = p_id;
  end if;

  if p_kind = 'receita' then
    insert into public.entries (environment, transaction_id, account_id, amount) values (p_environment, v_id, p_account_id,  v_amount);
    insert into public.entries (environment, transaction_id, account_id, category_id, amount) values (p_environment, v_id, v_internal, p_category_id, -v_amount);
  else
    insert into public.entries (environment, transaction_id, account_id, amount) values (p_environment, v_id, p_account_id, -v_amount);
    insert into public.entries (environment, transaction_id, account_id, category_id, amount) values (p_environment, v_id, v_internal, p_category_id,  v_amount);
  end if;

  return v_id;
end;
$$;

-- ---------- transferência ----------
-- Mesmo ambiente: um lançamento. PF <-> PJ: um lançamento em cada ambiente,
-- ligados pelo mesmo transfer_group_id. Nunca é receita nem despesa.

create function public.save_transfer(
  p_from_account_id uuid,
  p_to_account_id   uuid,
  p_description     text,
  p_occurred_on     date,
  p_amount          numeric,
  p_notes           text default null,
  p_group_id        uuid default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_amount  numeric(18, 2) := round(coalesce(p_amount, 0), 2);
  v_from    record;
  v_to      record;
  v_group   uuid := coalesce(p_group_id, gen_random_uuid());
  v_tx      uuid;
  v_notes   text := nullif(btrim(p_notes), '');
begin
  if v_amount <= 0 then
    raise exception 'Informe um valor maior que zero.';
  end if;
  if p_occurred_on is null then
    raise exception 'Informe a data.';
  end if;
  if p_from_account_id = p_to_account_id then
    raise exception 'A conta de destino precisa ser diferente da origem.';
  end if;

  select id, environment into v_from from public.accounts where id = p_from_account_id and kind <> 'interna';
  select id, environment into v_to   from public.accounts where id = p_to_account_id   and kind <> 'interna';
  if v_from.id is null or v_to.id is null then
    raise exception 'Escolha contas válidas para a transferência.';
  end if;

  if p_group_id is not null then
    delete from public.transactions where transfer_group_id = p_group_id and kind = 'transferencia';
    if not found then
      raise exception 'Transferência não encontrada.';
    end if;
  end if;

  if v_from.environment = v_to.environment then
    v_tx := gen_random_uuid();
    insert into public.transactions (id, environment, kind, description, occurred_on, settled_on, status, notes, transfer_group_id)
    values (v_tx, v_from.environment, 'transferencia', btrim(p_description), p_occurred_on, p_occurred_on, 'pago', v_notes, v_group);
    insert into public.entries (environment, transaction_id, account_id, amount) values (v_from.environment, v_tx, v_from.id, -v_amount);
    insert into public.entries (environment, transaction_id, account_id, amount) values (v_from.environment, v_tx, v_to.id,    v_amount);
  else
    -- lado de origem
    v_tx := gen_random_uuid();
    insert into public.transactions (id, environment, kind, description, occurred_on, settled_on, status, notes, transfer_group_id)
    values (v_tx, v_from.environment, 'transferencia', btrim(p_description), p_occurred_on, p_occurred_on, 'pago', v_notes, v_group);
    insert into public.entries (environment, transaction_id, account_id, amount) values (v_from.environment, v_tx, v_from.id, -v_amount);
    insert into public.entries (environment, transaction_id, account_id, amount)
      values (v_from.environment, v_tx, public.internal_account(v_from.environment, 'Transferências'), v_amount);
    -- lado de destino
    v_tx := gen_random_uuid();
    insert into public.transactions (id, environment, kind, description, occurred_on, settled_on, status, notes, transfer_group_id)
    values (v_tx, v_to.environment, 'transferencia', btrim(p_description), p_occurred_on, p_occurred_on, 'pago', v_notes, v_group);
    insert into public.entries (environment, transaction_id, account_id, amount)
      values (v_to.environment, v_tx, public.internal_account(v_to.environment, 'Transferências'), -v_amount);
    insert into public.entries (environment, transaction_id, account_id, amount) values (v_to.environment, v_tx, v_to.id, v_amount);
  end if;

  return v_group;
end;
$$;

-- ---------- excluir e marcar como pago ----------

create function public.delete_transaction(p_id uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_kind  text;
  v_group uuid;
begin
  select kind, transfer_group_id into v_kind, v_group from public.transactions where id = p_id;
  if not found then
    raise exception 'Lançamento não encontrado.';
  end if;
  if v_kind = 'transferencia' and v_group is not null then
    delete from public.transactions where transfer_group_id = v_group;  -- os dois lados
  else
    delete from public.transactions where id = p_id;
  end if;
end;
$$;

create function public.mark_paid(p_id uuid, p_paid boolean default true)
returns void
language plpgsql
set search_path = public
as $$
begin
  update public.transactions
     set status = case when p_paid then 'pago' else 'pendente' end,
         settled_on = case when p_paid then public.today_br() end
   where id = p_id and kind in ('receita', 'despesa');
  if not found then
    raise exception 'Lançamento não encontrado.';
  end if;
end;
$$;

-- ---------- lista de lançamentos ----------

create view public.transaction_list
with (security_invoker = true) as
select t.id, t.owner_id, t.environment, t.kind, t.description, t.occurred_on, t.due_on, t.settled_on,
       t.status, t.notes, t.payment_method_id, pm.name as payment_method, t.transfer_group_id,
       (select coalesce(sum(abs(e.amount)), 0) / 2 from public.entries e where e.transaction_id = t.id)::numeric(18, 2) as amount,
       own.account_id, own.account_name,
       tr.from_account_id, tr.from_account_name, tr.to_account_id, tr.to_account_name,
       cat.category_id, cat.category_name, cat.category_parent_id, cat.category_parent_name
from public.transactions t
left join public.payment_methods pm on pm.id = t.payment_method_id
left join lateral (
  select e.account_id, a.name as account_name
  from public.entries e join public.accounts a on a.id = e.account_id
  where e.transaction_id = t.id and a.kind <> 'interna'
  order by e.amount
  limit 1
) own on true
left join lateral (
  select (array_agg(e.account_id order by e.amount))[1]       as from_account_id,
         (array_agg(a.name       order by e.amount))[1]       as from_account_name,
         (array_agg(e.account_id order by e.amount desc))[1]  as to_account_id,
         (array_agg(a.name       order by e.amount desc))[1]  as to_account_name
  from public.transactions t2
  join public.entries e  on e.transaction_id = t2.id
  join public.accounts a on a.id = e.account_id and a.kind <> 'interna'
  where t.kind = 'transferencia' and t2.transfer_group_id = t.transfer_group_id
) tr on true
left join lateral (
  select e.category_id, c.name as category_name, c.parent_id as category_parent_id, p.name as category_parent_name
  from public.entries e
  join public.categories c on c.id = e.category_id
  left join public.categories p on p.id = c.parent_id
  where e.transaction_id = t.id
  limit 1
) cat on true;

-- ---------- totais por mês e categoria (calculados no banco) ----------
-- Receita/despesa contam na data do lançamento, pagos ou pendentes.
-- Transferências nunca entram. Subcategorias somam na categoria principal.

create function public.report_rows(
  p_environment public.environment default null,
  p_from        date default null,
  p_to          date default null
)
returns table (
  environment   public.environment,
  month         date,
  kind          text,
  status        text,
  category_id   uuid,
  category_name text,
  total         numeric
)
language sql
stable
set search_path = public
as $$
  select t.environment,
         date_trunc('month', t.occurred_on)::date,
         t.kind,
         t.status,
         coalesce(p.id, c.id),
         coalesce(p.name, c.name),
         sum(case when t.kind = 'receita' then -e.amount else e.amount end)::numeric(18, 2)
  from public.transactions t
  join public.entries e  on e.transaction_id = t.id
  join public.accounts a on a.id = e.account_id and a.kind = 'interna'
  left join public.categories c on c.id = e.category_id
  left join public.categories p on p.id = c.parent_id
  where t.kind in ('receita', 'despesa')
    and (p_environment is null or t.environment = p_environment)
    and (p_from is null or t.occurred_on >= p_from)
    and (p_to   is null or t.occurred_on <= p_to)
  group by 1, 2, 3, 4, 5, 6;
$$;

-- ---------- permissões ----------

revoke all on public.transaction_list from public, anon, authenticated;
grant select on public.transaction_list to authenticated;

revoke all on function
  public.internal_account(public.environment, text),
  public.today_br(),
  public.save_transaction(public.environment, text, text, date, numeric, uuid, uuid, uuid, text, date, text, uuid),
  public.save_transfer(uuid, uuid, text, date, numeric, text, uuid),
  public.delete_transaction(uuid),
  public.mark_paid(uuid, boolean),
  public.report_rows(public.environment, date, date)
  from public, anon;

grant execute on function
  public.internal_account(public.environment, text),
  public.today_br(),
  public.save_transaction(public.environment, text, text, date, numeric, uuid, uuid, uuid, text, date, text, uuid),
  public.save_transfer(uuid, uuid, text, date, numeric, text, uuid),
  public.delete_transaction(uuid),
  public.mark_paid(uuid, boolean),
  public.report_rows(public.environment, date, date)
  to authenticated;

-- Quem já existia ganha a conta interna "Transferências" no próximo login,
-- porque o app chama bootstrap_user() ao abrir.
