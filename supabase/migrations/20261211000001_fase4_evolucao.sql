-- Fase 4 (parte 3): evolução do patrimônio. Rode UMA vez no SQL Editor.
-- O app guarda uma "foto" por dia e ambiente (contas, investimentos, dívidas) ao abrir o Painel.
-- Se rodar de novo no mesmo dia, a foto do dia é atualizada, nunca duplicada.

create table public.net_worth_snapshots (
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  snap_on     date not null,
  cash        numeric(18, 2) not null,
  invested    numeric(18, 2) not null,
  debt        numeric(18, 2) not null,
  created_at  timestamptz not null default now(),
  primary key (owner_id, environment, snap_on)
);
alter table public.net_worth_snapshots enable row level security;
alter table public.net_worth_snapshots force row level security;
create policy snapshots_owner on public.net_worth_snapshots
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.net_worth_snapshots from public, anon, authenticated;
grant select, insert, update on public.net_worth_snapshots to authenticated;

create function public.take_net_worth_snapshot()
returns void
language plpgsql
set search_path = public
as $$
declare
  e public.environment;
  v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  foreach e in array enum_range(null::public.environment) loop
    insert into public.net_worth_snapshots (environment, snap_on, cash, invested, debt)
    values (
      e, v_today,
      coalesce((select sum(balance) from public.account_balances where environment = e and kind in ('banco', 'poupanca', 'carteira', 'caixa')), 0),
      coalesce((select sum(market_value) from public.security_positions where environment = e and quantity > 0), 0),
      -coalesce((select sum(balance) from public.account_balances where environment = e and kind in ('cartao', 'a_pagar', 'emprestimo')), 0))
    on conflict (owner_id, environment, snap_on)
    do update set cash = excluded.cash, invested = excluded.invested, debt = excluded.debt;
  end loop;
end;
$$;
revoke all on function public.take_net_worth_snapshot() from public, anon;
grant execute on function public.take_net_worth_snapshot() to authenticated;
