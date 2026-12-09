-- Fase 3 (parte 2): dívidas e empréstimos.
-- Rode UMA vez no SQL Editor do Supabase (depois do SQL de cartões).
--
-- Regras:
--  * receber o empréstimo NÃO é receita: o dinheiro entra na conta e a dívida (saldo negativo) nasce;
--  * cada parcela tem uma parte de principal (abate a dívida) e uma de juros (vira despesa ao pagar);
--  * dívida que já existia antes do app entra como saldo inicial, sem mexer em nenhuma conta.

alter table public.installments
  add column principal numeric(18, 2) check (principal is null or (principal > 0 and principal <= amount));

-- a lista de parcelas passa a mostrar o principal (vazio = parcela de cartão, tudo principal)
create or replace view public.installment_list
with (security_invoker = true) as
select i.id, i.owner_id, i.environment, i.transaction_id, t.description, t.occurred_on as purchase_on,
       i.account_id, a.name as account_name, a.kind as account_kind,
       i.number, i.total_count, i.due_on, i.amount,
       i.payment_transaction_id, pt.occurred_on as paid_on,
       coalesce(i.principal, i.amount)::numeric(18, 2) as principal
from public.installments i
join public.transactions t on t.id = i.transaction_id
join public.accounts a on a.id = i.account_id
left join public.transactions pt on pt.id = i.payment_transaction_id;

-- ---------- cadastrar dívida ----------
create function public.create_debt(
  p_environment        public.environment,
  p_name               text,
  p_principal          numeric,      -- quanto foi emprestado (ou quanto falta, se já existia)
  p_installments       int,
  p_installment_amount numeric,      -- valor de cada parcela, com juros
  p_first_due_on       date,
  p_received_on        date,
  p_into_account_id    uuid default null,   -- conta que recebeu o dinheiro; vazio = dívida que já existia
  p_notes              text default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_principal numeric(18, 2) := round(coalesce(p_principal, 0), 2);
  v_amount    numeric(18, 2) := round(coalesce(p_installment_amount, 0), 2);
  v_cents     bigint;
  v_debt      uuid;
  v_tx        uuid := gen_random_uuid();
  v_into      uuid;
begin
  if coalesce(btrim(p_name), '') = '' then raise exception 'Informe o nome da dívida.'; end if;
  if v_principal <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  if p_installments is null or p_installments not between 1 and 120 then
    raise exception 'O número de parcelas deve ficar entre 1 e 120.';
  end if;
  if v_amount <= 0 then raise exception 'Informe o valor da parcela.'; end if;
  if v_amount * p_installments < v_principal then
    raise exception 'As parcelas somam menos que o valor da dívida. Confira os valores.';
  end if;
  if p_first_due_on is null or p_received_on is null then raise exception 'Informe as datas.'; end if;

  if p_into_account_id is not null then
    select id into v_into from public.accounts
     where id = p_into_account_id and environment = p_environment and kind in ('banco', 'poupanca', 'carteira', 'caixa');
    if v_into is null then raise exception 'Escolha uma conta ou carteira deste ambiente (PF ou PJ).'; end if;
  end if;

  begin
    insert into public.accounts (environment, name, kind) values (p_environment, btrim(p_name), 'emprestimo') returning id into v_debt;
  exception when unique_violation then
    raise exception 'Já existe uma conta, cartão ou dívida com esse nome.';
  end;

  if v_into is not null then
    insert into public.transactions (id, environment, kind, description, occurred_on, settled_on, status, notes, transfer_group_id)
    values (v_tx, p_environment, 'transferencia', 'Empréstimo: ' || btrim(p_name), p_received_on, p_received_on, 'pago', nullif(btrim(p_notes), ''), gen_random_uuid());
    insert into public.entries (environment, transaction_id, account_id, amount) values (p_environment, v_tx, v_into, v_principal);
    insert into public.entries (environment, transaction_id, account_id, amount) values (p_environment, v_tx, v_debt, -v_principal);
  else
    insert into public.transactions (id, environment, kind, description, occurred_on, settled_on, status, notes)
    values (v_tx, p_environment, 'ajuste', 'Saldo inicial: ' || btrim(p_name), p_received_on, p_received_on, 'pago', nullif(btrim(p_notes), ''));
    insert into public.entries (environment, transaction_id, account_id, amount) values (p_environment, v_tx, v_debt, -v_principal);
    insert into public.entries (environment, transaction_id, account_id, amount)
      values (p_environment, v_tx, public.internal_account(p_environment, 'Ajuste de saldo'), v_principal);
  end if;

  -- o principal é repartido igual entre as parcelas; o resto de cada parcela é juros
  v_cents := round(v_principal * 100);
  insert into public.installments (environment, transaction_id, account_id, number, total_count, due_on, amount, principal)
  select p_environment, v_tx, v_debt, n, p_installments, (p_first_due_on + ((n - 1) * interval '1 month'))::date, v_amount,
         ((v_cents / p_installments) + case when n <= v_cents % p_installments then 1 else 0 end)::numeric / 100
  from generate_series(1, p_installments) as n
  where ((v_cents / p_installments) + case when n <= v_cents % p_installments then 1 else 0 end) > 0;

  return v_debt;
end;
$$;

-- ---------- pagar parcelas (cartão, a pagar e dívidas) ----------
-- Sem juros: transferência da conta para a dívida/cartão (não é despesa).
-- Com juros: um lançamento de despesa só com a parte de juros; o principal abate a dívida.
create or replace function public.pay_installments(p_ids uuid[], p_from_account_id uuid, p_paid_on date)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_n         int;
  v_acc       uuid;
  v_env       public.environment;
  v_total     numeric(18, 2);
  v_principal numeric(18, 2);
  v_due       date;
  v_name      text;
  v_group     uuid;
  v_tx        uuid;
  v_from      public.environment;
  v_desc      text;
begin
  if p_ids is null or cardinality(p_ids) = 0 then raise exception 'Escolha as parcelas a pagar.'; end if;
  if p_paid_on is null then raise exception 'Informe a data do pagamento.'; end if;

  select count(*), min(account_id::text)::uuid, min(environment::text)::public.environment, sum(amount), sum(coalesce(principal, amount)), min(due_on)
    into v_n, v_acc, v_env, v_total, v_principal, v_due
    from public.installments where id = any (p_ids) and payment_transaction_id is null;
  if v_n <> cardinality(p_ids) then raise exception 'Alguma parcela não existe ou já foi paga.'; end if;
  if exists (select 1 from public.installments where id = any (p_ids) and account_id <> v_acc) then
    raise exception 'Pague de uma vez só parcelas do mesmo cartão ou da mesma dívida.';
  end if;

  select environment into v_from from public.accounts
   where id = p_from_account_id and kind in ('banco', 'poupanca', 'carteira', 'caixa');
  if v_from is null or v_from <> v_env then
    raise exception 'Pague com uma conta ou carteira do mesmo ambiente (PF ou PJ).';
  end if;

  select name into v_name from public.accounts where id = v_acc;
  v_desc := 'Pagamento ' || v_name || ' · venc. ' || to_char(v_due, 'DD/MM/YYYY');

  if v_total = v_principal then
    v_group := public.save_transfer(p_from_account_id, v_acc, v_desc, p_paid_on, v_total);
    select id into v_tx from public.transactions where transfer_group_id = v_group limit 1;
  else
    v_tx := gen_random_uuid();
    insert into public.transactions (id, environment, kind, description, occurred_on, settled_on, status)
    values (v_tx, v_env, 'despesa', v_desc, p_paid_on, p_paid_on, 'pago');
    insert into public.entries (environment, transaction_id, account_id, amount) values (v_env, v_tx, p_from_account_id, -v_total);
    insert into public.entries (environment, transaction_id, account_id, amount) values (v_env, v_tx, v_acc, v_principal);
    insert into public.entries (environment, transaction_id, account_id, amount)
      values (v_env, v_tx, public.internal_account(v_env, 'Despesas'), v_total - v_principal);
  end if;

  update public.installments set payment_transaction_id = v_tx where id = any (p_ids);
  return v_tx;
end;
$$;

revoke all on public.installment_list from public, anon;
grant select on public.installment_list to authenticated;
revoke all on function public.create_debt(public.environment, text, numeric, int, numeric, date, date, uuid, text) from public, anon;
grant execute on function public.create_debt(public.environment, text, numeric, int, numeric, date, date, uuid, text) to authenticated;
revoke all on function public.pay_installments(uuid[], uuid, date) from public, anon;
grant execute on function public.pay_installments(uuid[], uuid, date) to authenticated;
