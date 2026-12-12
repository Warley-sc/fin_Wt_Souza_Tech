-- Fase 6 (parte 2): metas. Rode UMA vez no SQL Editor.
-- Uma meta tem um valor alvo e, se quiser, uma data. O progresso vem de uma conta
-- (poupança, carteira, conta de investimento...) ou de um valor que você atualiza à mão.

create table public.goals (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment   public.environment not null,
  name          text not null check (length(btrim(name)) between 1 and 80),
  target_amount numeric(18, 2) not null check (target_amount > 0),
  target_on     date,
  account_id    uuid,
  manual_amount numeric(18, 2) not null default 0 check (manual_amount >= 0),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  foreign key (account_id, owner_id, environment) references public.accounts (id, owner_id, environment)
);
create index goals_env on public.goals (environment, active);

-- A conta da meta precisa guardar dinheiro (não pode ser cartão, dívida nem conta interna).
create function public.goals_check() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.account_id is not null and not exists (
    select 1 from public.accounts where id = new.account_id and kind in ('banco', 'poupanca', 'carteira', 'caixa', 'investimento')) then
    raise exception 'A conta da meta precisa ser uma conta, carteira, poupança ou conta de investimento.';
  end if;
  return new;
end;
$$;
create trigger goals_check before insert or update on public.goals for each row execute function public.goals_check();

alter table public.goals enable row level security;
alter table public.goals force row level security;
create policy goals_owner on public.goals
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.goals from public, anon, authenticated;
grant select, insert, delete on public.goals to authenticated;
grant update (name, target_amount, target_on, account_id, manual_amount, active) on public.goals to authenticated;
