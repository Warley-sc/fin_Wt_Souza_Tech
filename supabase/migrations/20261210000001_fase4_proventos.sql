-- Fase 4 (parte 2): rendimentos (proventos) lançados manualmente, como os de FIIs.
-- Rode UMA vez no SQL Editor do Supabase (depois do SQL de investimentos).
--
-- Regras:
--  * rendimento recebido é RECEITA na conta que recebeu (categoria "Rendimentos");
--  * rendimento anunciado fica "a receber" (pendente) e só vira dinheiro quando você marca como recebido;
--  * valor total = cotas elegíveis x valor por cota.

create table public.distributions (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment    public.environment not null,
  security_id    uuid not null,
  pay_date       date not null,
  per_share      numeric(18, 6) not null check (per_share > 0),
  quantity       numeric(24, 8) not null check (quantity > 0),
  transaction_id uuid not null unique,
  created_at     timestamptz not null default now(),
  foreign key (security_id, owner_id, environment) references public.securities (id, owner_id, environment),
  foreign key (transaction_id, owner_id, environment) references public.transactions (id, owner_id, environment) on delete cascade
);
create index distributions_sec on public.distributions (security_id, pay_date);

alter table public.distributions enable row level security;
alter table public.distributions force row level security;
create policy distributions_owner on public.distributions
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.distributions from public, anon, authenticated;
grant select, insert on public.distributions to authenticated;   -- só a função grava

create view public.distribution_list
with (security_invoker = true) as
select d.id, d.owner_id, d.environment, d.security_id, s.name as security_name, s.ticker, d.pay_date, d.per_share, d.quantity,
       round(d.quantity * d.per_share, 2)::numeric(18, 2) as total,
       t.status, d.transaction_id
from public.distributions d
join public.securities s on s.id = d.security_id
join public.transactions t on t.id = d.transaction_id;
revoke all on public.distribution_list from public, anon;
grant select on public.distribution_list to authenticated;

create function public.save_distribution(
  p_security_id     uuid,
  p_pay_date        date,
  p_per_share       numeric,
  p_quantity        numeric,          -- cotas elegíveis; vazio = quantas você tem hoje
  p_cash_account_id uuid,
  p_status          text default 'pago'
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  s       record;
  v_qty   numeric;
  v_total numeric(18, 2);
  v_cat   uuid;
  v_tx    uuid;
begin
  if p_status not in ('pago', 'pendente') then raise exception 'Situação inválida.'; end if;
  if coalesce(p_per_share, 0) <= 0 then raise exception 'Informe o valor por cota.'; end if;
  if p_pay_date is null then raise exception 'Informe a data do pagamento.'; end if;

  select id, environment, name into s from public.securities where id = p_security_id;
  if s.id is null then raise exception 'Ativo não encontrado.'; end if;

  v_qty := coalesce(p_quantity, (select quantity from public.position_of(s.id)));
  if coalesce(v_qty, 0) <= 0 then raise exception 'Informe a quantidade de cotas: você não tem este ativo hoje.'; end if;
  v_total := round(v_qty * p_per_share, 2);
  if v_total <= 0 then raise exception 'O valor total do rendimento ficou menor que 1 centavo.'; end if;

  if not exists (select 1 from public.accounts where id = p_cash_account_id and environment = s.environment
                  and kind in ('banco', 'poupanca', 'carteira', 'caixa')) then
    raise exception 'Escolha uma conta ou carteira do mesmo ambiente (PF ou PJ).';
  end if;

  select id into v_cat from public.categories
   where environment = s.environment and kind = 'receita' and parent_id is null and name = 'Rendimentos' limit 1;
  if v_cat is null then
    insert into public.categories (environment, name, kind) values (s.environment, 'Rendimentos', 'receita') returning id into v_cat;
  end if;

  v_tx := public.save_transaction(
    p_environment => s.environment, p_kind => 'receita',
    p_description => 'Rendimento ' || s.name, p_occurred_on => p_pay_date, p_amount => v_total,
    p_account_id => p_cash_account_id, p_category_id => v_cat, p_status => p_status,
    p_due_on => case when p_status = 'pendente' then p_pay_date end);

  insert into public.distributions (environment, security_id, pay_date, per_share, quantity, transaction_id)
  values (s.environment, s.id, p_pay_date, p_per_share, v_qty, v_tx);
  return v_tx;
end;
$$;

revoke all on function public.save_distribution(uuid, date, numeric, numeric, uuid, text) from public, anon;
grant execute on function public.save_distribution(uuid, date, numeric, numeric, uuid, text) to authenticated;
