-- Fase 4 (parte 1): investimentos manuais (ativos, compras e vendas, preço médio, cotação).
-- Rode UMA vez no SQL Editor do Supabase.
--
-- Regras:
--  * comprar/aportar é transferência da conta para a instituição de investimento: NÃO é despesa;
--  * a conta de investimento guarda o CUSTO; o valor de mercado vem da posição x cotação que você informa;
--  * preço médio: cada compra soma (quantidade x preço + taxas) ao custo; venda não altera o preço médio;
--  * venda: o lucro ou prejuízo (valor recebido - custo da parte vendida) vira receita ou despesa.

-- ---------- ativos ----------
create table public.securities (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  name        text not null check (char_length(btrim(name)) between 1 and 80),
  ticker      text check (ticker is null or char_length(ticker) between 1 and 20),
  kind        text not null check (kind in ('acao', 'fii', 'etf', 'renda_fixa', 'tesouro', 'cripto', 'outro')),
  account_id  uuid not null,       -- instituição (conta do tipo investimento) onde está guardado
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  unique (owner_id, environment, name),
  unique (id, owner_id, environment),
  foreign key (account_id, owner_id, environment) references public.accounts (id, owner_id, environment)
);

create function public.check_security_account() returns trigger
language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from public.accounts a where a.id = new.account_id and a.kind = 'investimento') then
    raise exception 'A instituição precisa ser uma conta de investimento.';
  end if;
  new.ticker := nullif(upper(btrim(new.ticker)), '');
  new.name := btrim(new.name);
  return new;
end $$;
create trigger securities_check before insert or update on public.securities
  for each row execute function public.check_security_account();

-- ---------- operações ----------
create table public.security_ops (
  id             uuid primary key default gen_random_uuid(),
  seq            bigint generated always as identity,
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment    public.environment not null,
  security_id    uuid not null,
  kind           text not null check (kind in ('compra', 'venda')),
  occurred_on    date not null,
  quantity       numeric(24, 8) not null check (quantity > 0),
  unit_price     numeric(18, 6) not null check (unit_price > 0),
  fees           numeric(18, 2) not null default 0 check (fees >= 0),
  transaction_id uuid not null unique,
  created_at     timestamptz not null default now(),
  foreign key (security_id, owner_id, environment) references public.securities (id, owner_id, environment),
  foreign key (transaction_id, owner_id, environment) references public.transactions (id, owner_id, environment) on delete cascade
);
create index security_ops_sec on public.security_ops (security_id, occurred_on, seq);

-- ---------- cotações (informadas por você) ----------
create table public.quotes (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  security_id uuid not null,
  quoted_on   date not null,
  price       numeric(18, 6) not null check (price > 0),
  created_at  timestamptz not null default now(),
  unique (security_id, quoted_on),
  foreign key (security_id, owner_id, environment) references public.securities (id, owner_id, environment) on delete cascade
);

alter table public.securities enable row level security;
alter table public.securities force row level security;
alter table public.security_ops enable row level security;
alter table public.security_ops force row level security;
alter table public.quotes enable row level security;
alter table public.quotes force row level security;
create policy securities_owner on public.securities using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy security_ops_owner on public.security_ops using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy quotes_owner on public.quotes using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.securities, public.security_ops, public.quotes from public, anon, authenticated;
grant select, insert, delete on public.securities to authenticated;
grant update (name, ticker, active) on public.securities to authenticated;
grant select, insert on public.security_ops to authenticated;      -- só as funções gravam operações
grant select, insert, update, delete on public.quotes to authenticated;

-- ---------- posição e preço médio ----------
create function public.position_of(p_security_id uuid)
returns table (quantity numeric, avg_price numeric, cost numeric)
language plpgsql
stable
set search_path = public
as $$
declare
  r      record;
  v_qty  numeric := 0;
  v_cost numeric := 0;   -- custo total da posição, com taxas
begin
  for r in select o.kind, o.quantity as q, o.unit_price as p, o.fees as f
             from public.security_ops o where o.security_id = p_security_id order by o.occurred_on, o.seq loop
    if r.kind = 'compra' then
      v_cost := v_cost + r.q * r.p + r.f;
      v_qty := v_qty + r.q;
    else
      -- venda tira a parte proporcional do custo; o preço médio não muda
      v_cost := v_cost - v_cost * (r.q / v_qty);
      v_qty := v_qty - r.q;
      if v_qty <= 0 then v_qty := 0; v_cost := 0; end if;
    end if;
  end loop;
  quantity := v_qty;
  avg_price := case when v_qty > 0 then v_cost / v_qty else 0 end;
  cost := round(v_cost, 2);
  return next;
end;
$$;

create view public.security_positions
with (security_invoker = true) as
select s.id, s.owner_id, s.environment, s.name, s.ticker, s.kind, s.account_id, a.name as account_name, s.active,
       p.quantity, round(p.avg_price, 6)::numeric(18, 6) as avg_price, p.cost,
       q.price as last_price, q.quoted_on,
       (q.price is not null) as has_quote,
       case when p.quantity = 0 then 0 else round(p.quantity * coalesce(q.price, p.avg_price), 2) end::numeric(18, 2) as market_value
from public.securities s
join public.accounts a on a.id = s.account_id
cross join lateral public.position_of(s.id) p
left join lateral (
  select price, quoted_on from public.quotes where security_id = s.id order by quoted_on desc limit 1
) q on true;

-- ---------- registrar compra ou venda ----------
create function public.save_investment_op(
  p_security_id     uuid,
  p_kind            text,
  p_occurred_on     date,
  p_quantity        numeric,
  p_unit_price      numeric,
  p_fees            numeric,
  p_cash_account_id uuid
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  s        record;
  v_cash   uuid;
  v_fees   numeric(18, 2) := round(coalesce(p_fees, 0), 2);
  v_gross  numeric(18, 2);
  v_pos    record;
  v_group  uuid;
  v_tx     uuid;
  v_cost   numeric(18, 2);
  v_net    numeric(18, 2);
  v_gain   numeric(18, 2);
  v_last   date;
begin
  if p_kind not in ('compra', 'venda') then raise exception 'Escolha compra ou venda.'; end if;
  if coalesce(p_quantity, 0) <= 0 then raise exception 'Informe a quantidade.'; end if;
  if coalesce(p_unit_price, 0) <= 0 then raise exception 'Informe o preço.'; end if;
  if v_fees < 0 then raise exception 'As taxas não podem ser negativas.'; end if;
  if p_occurred_on is null then raise exception 'Informe a data.'; end if;

  select id, environment, account_id, name into s from public.securities where id = p_security_id;
  if s.id is null then raise exception 'Ativo não encontrado.'; end if;

  select id into v_cash from public.accounts
   where id = p_cash_account_id and environment = s.environment and kind in ('banco', 'poupanca', 'carteira', 'caixa');
  if v_cash is null then raise exception 'Escolha uma conta ou carteira do mesmo ambiente (PF ou PJ).'; end if;

  select max(occurred_on) into v_last from public.security_ops where security_id = s.id;
  if v_last is not null and p_occurred_on < v_last then
    raise exception 'A data precisa ser igual ou depois da última operação deste ativo (%).', to_char(v_last, 'DD/MM/YYYY');
  end if;

  v_gross := round(p_quantity * p_unit_price, 2);

  if p_kind = 'compra' then
    v_group := public.save_transfer(v_cash, s.account_id, 'Compra ' || s.name, p_occurred_on, v_gross + v_fees);
    select id into v_tx from public.transactions where transfer_group_id = v_group limit 1;
  else
    select * into v_pos from public.position_of(s.id);
    if p_quantity > v_pos.quantity then
      raise exception 'Você só tem % deste ativo.', trim(trailing '.' from trim(trailing '0' from v_pos.quantity::text));
    end if;
    v_cost := round(v_pos.avg_price * p_quantity, 2);
    v_net := v_gross - v_fees;
    if v_net <= 0 then raise exception 'As taxas não podem ser maiores que o valor da venda.'; end if;
    v_gain := v_net - v_cost;
    if v_gain = 0 then
      v_group := public.save_transfer(s.account_id, v_cash, 'Venda ' || s.name, p_occurred_on, v_net);
      select id into v_tx from public.transactions where transfer_group_id = v_group limit 1;
    else
      v_tx := gen_random_uuid();
      insert into public.transactions (id, environment, kind, description, occurred_on, settled_on, status)
      values (v_tx, s.environment, case when v_gain > 0 then 'receita' else 'despesa' end,
              'Venda ' || s.name || case when v_gain > 0 then ' (lucro)' else ' (prejuízo)' end, p_occurred_on, p_occurred_on, 'pago');
      insert into public.entries (environment, transaction_id, account_id, amount) values (s.environment, v_tx, v_cash, v_net);
      insert into public.entries (environment, transaction_id, account_id, amount) values (s.environment, v_tx, s.account_id, -v_cost);
      insert into public.entries (environment, transaction_id, account_id, amount)
        values (s.environment, v_tx, public.internal_account(s.environment, case when v_gain > 0 then 'Receitas' else 'Despesas' end), -v_gain);
    end if;
  end if;

  insert into public.security_ops (environment, security_id, kind, occurred_on, quantity, unit_price, fees, transaction_id)
  values (s.environment, s.id, p_kind, p_occurred_on, p_quantity, p_unit_price, v_fees, v_tx);
  return v_tx;
end;
$$;

-- ---------- proteções ----------
-- Operação não se edita; só dá para apagar a MAIS RECENTE de cada ativo (para o preço médio não ficar errado).
create function public.guard_investment_tx() returns trigger
language plpgsql set search_path = public as $$
declare o record;
begin
  select id, security_id, seq into o from public.security_ops where transaction_id = old.id;
  if o.id is null then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'UPDATE' then
    raise exception 'Compra ou venda de investimento não pode ser editada. Apague a última operação e lance de novo.';
  end if;
  if exists (select 1 from public.security_ops where security_id = o.security_id and seq > o.seq) then
    raise exception 'Só dá para apagar a operação mais recente de cada ativo. Apague primeiro as posteriores.';
  end if;
  return old;
end $$;
create trigger investment_guard_update before update on public.transactions
  for each row execute function public.guard_investment_tx();
create trigger investment_guard_delete before delete on public.transactions
  for each row execute function public.guard_investment_tx();

revoke all on function public.check_security_account(), public.guard_investment_tx() from public, anon, authenticated;
revoke all on function public.position_of(uuid) from public, anon;
grant execute on function public.position_of(uuid) to authenticated;
revoke all on function public.save_investment_op(uuid, text, date, numeric, numeric, numeric, uuid) from public, anon;
grant execute on function public.save_investment_op(uuid, text, date, numeric, numeric, numeric, uuid) to authenticated;
revoke all on public.security_positions from public, anon;
grant select on public.security_positions to authenticated;
