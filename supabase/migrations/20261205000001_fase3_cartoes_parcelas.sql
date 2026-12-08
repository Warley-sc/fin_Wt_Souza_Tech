-- Fase 3 (parte 1): cartão de crédito e compras parceladas.
-- Rode UMA vez no SQL Editor do Supabase.
--
-- Regras:
--  * a compra conta INTEIRA como despesa na data da compra;
--  * a dívida fica no cartão (ou na conta "A pagar", para parcelado sem cartão);
--  * as parcelas são valores a pagar, com vencimento;
--  * pagar fatura/parcela é transferência da conta para o cartão: reduz a dívida e não é nova despesa.

-- ---------- parcelas ----------
create table public.installments (
  id                     uuid primary key default gen_random_uuid(),
  owner_id               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment            public.environment not null,
  transaction_id         uuid not null,
  account_id             uuid not null,          -- cartão ou "A pagar"
  number                 smallint not null check (number >= 1),
  total_count            smallint not null check (total_count between 1 and 120),
  due_on                 date not null,
  amount                 numeric(18, 2) not null check (amount > 0),
  payment_transaction_id uuid,                   -- preenchido quando a parcela é paga
  created_at             timestamptz not null default now(),
  unique (transaction_id, number),
  check (number <= total_count),
  foreign key (transaction_id, owner_id, environment) references public.transactions (id, owner_id, environment) on delete cascade,
  foreign key (account_id, owner_id, environment) references public.accounts (id, owner_id, environment),
  -- apagar o pagamento reabre a parcela
  foreign key (payment_transaction_id, owner_id, environment) references public.transactions (id, owner_id, environment)
    on delete set null (payment_transaction_id)
);
create index installments_env_due on public.installments (environment, due_on);
create index installments_account on public.installments (account_id, due_on);

alter table public.installments enable row level security;
alter table public.installments force row level security;
create policy installments_owner on public.installments
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.installments from public, anon, authenticated;
-- as funções (que rodam como você, sob as regras de acesso) criam e quitam parcelas;
-- valor e vencimento não podem ser alterados depois
grant select, insert on public.installments to authenticated;
grant update (payment_transaction_id) on public.installments to authenticated;

-- ---------- vencimento da fatura ----------
-- Compra até o dia de fechamento entra na fatura do mês; depois, na do mês seguinte.
-- Se o dia de vencimento é menor ou igual ao de fechamento, a fatura vence no mês depois do fechamento.
create function public.card_due_date(p_closing int, p_due int, p_purchase date)
returns date
language sql
immutable
as $$
  with m as (
    select date_trunc('month', p_purchase)::date as d0,
           extract(day from (date_trunc('month', p_purchase) + interval '1 month - 1 day'))::int as last
  ),
  c as (
    select case when extract(day from p_purchase) > least(p_closing, m.last) then (m.d0 + interval '1 month')::date else m.d0 end as close_month
    from m
  ),
  d as (
    select (close_month + case when p_due <= p_closing then interval '1 month' else interval '0 month' end)::date as due_month from c
  )
  select (due_month + (least(p_due, extract(day from (due_month + interval '1 month - 1 day'))::int) - 1))::date from d;
$$;

-- ---------- lista de parcelas para o app ----------
create view public.installment_list
with (security_invoker = true) as
select i.id, i.owner_id, i.environment, i.transaction_id, t.description, t.occurred_on as purchase_on,
       i.account_id, a.name as account_name, a.kind as account_kind,
       i.number, i.total_count, i.due_on, i.amount,
       i.payment_transaction_id, pt.occurred_on as paid_on
from public.installments i
join public.transactions t on t.id = i.transaction_id
join public.accounts a on a.id = i.account_id
left join public.transactions pt on pt.id = i.payment_transaction_id;
revoke all on public.installment_list from public, anon, authenticated;
grant select on public.installment_list to authenticated;

-- ---------- compra no cartão ou parcelada ----------
create function public.save_card_purchase(
  p_environment       public.environment,
  p_description       text,
  p_occurred_on       date,
  p_amount            numeric,
  p_installments      int,
  p_account_id        uuid default null,   -- cartão; vazio = parcelado sem cartão ("A pagar")
  p_category_id       uuid default null,
  p_payment_method_id uuid default null,
  p_first_due_on      date default null,
  p_notes             text default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_id       uuid := gen_random_uuid();
  v_amount   numeric(18, 2) := round(coalesce(p_amount, 0), 2);
  v_cents    bigint;
  v_acc      record;
  v_first    date := p_first_due_on;
  v_internal uuid;
  v_cat_kind text;
begin
  if v_amount <= 0 then raise exception 'Informe um valor maior que zero.'; end if;
  if p_occurred_on is null then raise exception 'Informe a data.'; end if;
  if p_installments is null or p_installments not between 1 and 120 then
    raise exception 'O número de parcelas deve ficar entre 1 e 120.';
  end if;
  if coalesce(btrim(p_description), '') = '' then raise exception 'Informe a descrição.'; end if;

  if p_account_id is null then
    select id, kind, closing_day, due_day into v_acc from public.accounts
     where environment = p_environment and kind = 'a_pagar' order by created_at limit 1;
    if v_acc.id is null then
      insert into public.accounts (environment, name, kind) values (p_environment, 'A pagar', 'a_pagar')
      returning id, kind, closing_day, due_day into v_acc;
    end if;
  else
    select id, kind, closing_day, due_day into v_acc from public.accounts
     where id = p_account_id and environment = p_environment and kind in ('cartao', 'a_pagar') and active;
    if v_acc.id is null then raise exception 'Escolha um cartão deste ambiente (PF ou PJ).'; end if;
  end if;

  if v_first is null then
    if v_acc.kind = 'cartao' then
      if v_acc.closing_day is null or v_acc.due_day is null then
        raise exception 'Informe os dias de fechamento e de vencimento do cartão.';
      end if;
      v_first := public.card_due_date(v_acc.closing_day, v_acc.due_day, p_occurred_on);
    else
      raise exception 'Informe o vencimento da primeira parcela.';
    end if;
  end if;

  if p_category_id is not null then
    select kind into v_cat_kind from public.categories where id = p_category_id and environment = p_environment;
    if v_cat_kind is distinct from 'despesa' then
      raise exception 'A categoria precisa ser de despesa e do mesmo ambiente.';
    end if;
  end if;
  v_internal := public.internal_account(p_environment, 'Despesas');
  if v_internal is null then raise exception 'Contas internas não encontradas. Entre no app novamente.'; end if;

  insert into public.transactions (id, environment, kind, description, occurred_on, settled_on, status, payment_method_id, notes)
  values (v_id, p_environment, 'despesa', btrim(p_description), p_occurred_on, p_occurred_on, 'pago', p_payment_method_id, nullif(btrim(p_notes), ''));
  insert into public.entries (environment, transaction_id, account_id, amount) values (p_environment, v_id, v_acc.id, -v_amount);
  insert into public.entries (environment, transaction_id, account_id, category_id, amount) values (p_environment, v_id, v_internal, p_category_id, v_amount);

  -- R$ 100 em 3 vira 33,34 + 33,33 + 33,33 (a sobra de centavos vai para as primeiras)
  v_cents := round(v_amount * 100);
  insert into public.installments (environment, transaction_id, account_id, number, total_count, due_on, amount)
  select p_environment, v_id, v_acc.id, n, p_installments,
         (v_first + ((n - 1) * interval '1 month'))::date,
         ((v_cents / p_installments) + case when n <= v_cents % p_installments then 1 else 0 end)::numeric / 100
  from generate_series(1, p_installments) as n;

  return v_id;
end;
$$;

-- ---------- pagar fatura / parcelas ----------
create function public.pay_installments(p_ids uuid[], p_from_account_id uuid, p_paid_on date)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_n      int;
  v_acc    uuid;
  v_env    public.environment;
  v_total  numeric(18, 2);
  v_due    date;
  v_name   text;
  v_group  uuid;
  v_tx     uuid;
  v_from   public.environment;
begin
  if p_ids is null or cardinality(p_ids) = 0 then raise exception 'Escolha as parcelas a pagar.'; end if;
  if p_paid_on is null then raise exception 'Informe a data do pagamento.'; end if;

  select count(*), min(account_id::text)::uuid, min(environment::text)::public.environment, sum(amount), min(due_on)
    into v_n, v_acc, v_env, v_total, v_due
    from public.installments where id = any (p_ids) and payment_transaction_id is null;
  if v_n <> cardinality(p_ids) then raise exception 'Alguma parcela não existe ou já foi paga.'; end if;
  if exists (select 1 from public.installments where id = any (p_ids) and account_id <> v_acc) then
    raise exception 'Pague de uma vez só parcelas do mesmo cartão (ou do mesmo "A pagar").';
  end if;

  select environment into v_from from public.accounts
   where id = p_from_account_id and kind in ('banco', 'poupanca', 'carteira', 'caixa');
  if v_from is null or v_from <> v_env then
    raise exception 'Pague com uma conta ou carteira do mesmo ambiente (PF ou PJ).';
  end if;

  select name into v_name from public.accounts where id = v_acc;
  v_group := public.save_transfer(p_from_account_id, v_acc,
               'Pagamento ' || v_name || ' · venc. ' || to_char(v_due, 'DD/MM/YYYY'), p_paid_on, v_total);
  select id into v_tx from public.transactions where transfer_group_id = v_group limit 1;
  update public.installments set payment_transaction_id = v_tx where id = any (p_ids);
  return v_tx;
end;
$$;

-- ---------- proteções ----------
-- Compra parcelada não se edita (apague e lance de novo): evita ficar diferente das parcelas.
create function public.guard_purchase() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if exists (select 1 from public.installments where transaction_id = old.id) then
      raise exception 'Compra no cartão ou parcelada não pode ser editada. Apague e lance de novo.';
    end if;
    return new;
  end if;
  if exists (select 1 from public.installments where transaction_id = old.id and payment_transaction_id is not null) then
    raise exception 'Esta compra já tem parcelas pagas. Desfaça os pagamentos (apague as transferências de pagamento) antes.';
  end if;
  return old;
end $$;
create trigger purchase_guard_update before update on public.transactions
  for each row execute function public.guard_purchase();
create trigger purchase_guard_delete before delete on public.transactions
  for each row execute function public.guard_purchase();

-- Apagar em lote: se a compra e o pagamento vão juntos, reabre as parcelas antes.
create or replace function public.delete_transactions(p_ids uuid[])
returns text[]
language plpgsql
set search_path = public
as $$
declare
  v_all   uuid[];
  v_paths text[];
begin
  select coalesce(array_agg(distinct t.id), '{}') into v_all
  from public.transactions t
  where t.id = any (p_ids)
     or t.transfer_group_id in (
          select x.transfer_group_id from public.transactions x
          where x.id = any (p_ids) and x.transfer_group_id is not null);

  select coalesce(array_agg(a.path), '{}') into v_paths
  from public.attachments a where a.transaction_id = any (v_all);

  update public.installments set payment_transaction_id = null where payment_transaction_id = any (v_all);
  delete from public.transactions where id = any (v_all);
  return v_paths;
end;
$$;

revoke all on function public.guard_purchase(), public.card_due_date(int, int, date) from public, anon, authenticated;
grant execute on function public.card_due_date(int, int, date) to authenticated;
revoke all on function public.save_card_purchase(public.environment, text, date, numeric, int, uuid, uuid, uuid, date, text) from public, anon;
grant execute on function public.save_card_purchase(public.environment, text, date, numeric, int, uuid, uuid, uuid, date, text) to authenticated;
revoke all on function public.pay_installments(uuid[], uuid, date) from public, anon;
grant execute on function public.pay_installments(uuid[], uuid, date) to authenticated;
revoke all on function public.delete_transactions(uuid[]) from public, anon;
grant execute on function public.delete_transactions(uuid[]) to authenticated;
