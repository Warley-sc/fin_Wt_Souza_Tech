-- =====================================================================
-- WT finanças · Fase 1 · Base do banco
-- Rode este arquivo uma vez no SQL Editor do Supabase.
--
-- O que ele cria:
--   settings, payment_methods, accounts, categories, transactions, entries
--   + a view account_balances (saldo sempre calculado das partidas)
--   + a função bootstrap_user() (cria contas e categorias iniciais)
--
-- Regras de segurança:
--   * RLS ligado e forçado em TODAS as tabelas
--   * só o papel "authenticated" (logado) acessa; "anon" não tem permissão nenhuma
--   * cada linha só é visível ao dono (owner_id = auth.uid())
--   * PF e PJ não se misturam: chaves estrangeiras compostas amarram
--     lançamento, partida, conta e categoria ao mesmo dono E ao mesmo ambiente
--   * cada lançamento precisa de 2+ partidas que somam zero
-- =====================================================================

-- ---------- tipos e funções auxiliares ----------

create type public.environment as enum ('PF', 'PJ');

create function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------- settings (uma linha por usuário) ----------

create table public.settings (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null unique default auth.uid() references auth.users (id) on delete cascade,
  theme       text not null default 'dark'  check (theme in ('dark', 'light')),
  accent      text not null default 'rosa'  check (accent in ('rosa', 'roxo', 'azul', 'verde')),
  hide_values boolean not null default false,
  alerts      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- meios de pagamento (valem para PF e PJ) ----------

create table public.payment_methods (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 60),
  class      text not null check (class in ('debito', 'credito', 'pix', 'transferencia', 'boleto', 'dinheiro', 'outro')),
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, name),
  unique (id, owner_id)
);

-- ---------- contas ----------

create table public.accounts (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  name        text not null check (char_length(name) between 1 and 80),
  kind        text not null check (kind in ('banco', 'poupanca', 'carteira', 'caixa', 'investimento', 'cartao', 'emprestimo', 'a_pagar', 'interna')),
  closing_day smallint check (closing_day between 1 and 31),
  due_day     smallint check (due_day between 1 and 31),
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (owner_id, environment, name),
  unique (id, owner_id, environment)
);

-- ---------- categorias ----------

create table public.categories (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  name        text not null check (char_length(name) between 1 and 80),
  kind        text not null check (kind in ('despesa', 'receita')),
  icon        text,
  color       text,
  parent_id   uuid,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (id, owner_id, environment),
  -- subcategoria só dentro do mesmo dono e do mesmo ambiente
  foreign key (parent_id, owner_id, environment) references public.categories (id, owner_id, environment)
);

create unique index categories_unique_name
  on public.categories (owner_id, environment, kind, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), name);

-- ---------- lançamentos (cabeçalho) ----------

create table public.transactions (
  id                uuid primary key default gen_random_uuid(),
  owner_id          uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment       public.environment not null,
  kind              text not null check (kind in ('receita', 'despesa', 'transferencia', 'ajuste')),
  description       text not null check (char_length(description) between 1 and 200),
  occurred_on       date not null,
  due_on            date,
  settled_on        date,
  status            text not null default 'pago' check (status in ('pendente', 'pago')),
  payment_method_id uuid,
  notes             text,
  transfer_group_id uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (id, owner_id, environment),
  foreign key (payment_method_id, owner_id) references public.payment_methods (id, owner_id)
);

create index transactions_env_date on public.transactions (environment, occurred_on desc);

-- ---------- partidas (as linhas do livro-razão) ----------

create table public.entries (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment    public.environment not null,
  transaction_id uuid not null,
  account_id     uuid not null,
  category_id    uuid,
  amount         numeric(18, 2) not null check (amount <> 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  -- lançamento, conta e categoria precisam ser do mesmo dono e do mesmo ambiente da partida
  foreign key (transaction_id, owner_id, environment) references public.transactions (id, owner_id, environment) on delete cascade,
  foreign key (account_id, owner_id, environment)     references public.accounts (id, owner_id, environment),
  foreign key (category_id, owner_id, environment)    references public.categories (id, owner_id, environment)
);

create index entries_account     on public.entries (account_id);
create index entries_transaction on public.entries (transaction_id);

-- ---------- soma zero: conferida no fim de cada operação ----------

create function public.check_transaction_balanced()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  ids uuid[] := '{}';
  tid uuid;
  n   integer;
  s   numeric;
begin
  if tg_table_name = 'transactions' then
    ids := array[new.id];
  else
    if tg_op in ('INSERT', 'UPDATE') then ids := ids || new.transaction_id; end if;
    if tg_op in ('UPDATE', 'DELETE') then ids := ids || old.transaction_id; end if;
  end if;

  foreach tid in array ids loop
    -- lançamento apagado: nada a conferir
    if exists (select 1 from public.transactions where id = tid) then
      select count(*), coalesce(sum(amount), 0) into n, s
      from public.entries where transaction_id = tid;
      if n < 2 or s <> 0 then
        raise exception 'O lançamento % precisa de 2 ou mais partidas que somem zero (partidas: %, soma: %).', tid, n, s
          using errcode = '23514';
      end if;
    end if;
  end loop;
  return null;
end;
$$;

create constraint trigger transactions_must_balance
  after insert on public.transactions
  deferrable initially deferred
  for each row execute function public.check_transaction_balanced();

create constraint trigger entries_must_balance
  after insert or update or delete on public.entries
  deferrable initially deferred
  for each row execute function public.check_transaction_balanced();

-- ---------- updated_at automático ----------

create trigger set_updated_at before update on public.settings        for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.payment_methods for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.accounts        for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.categories      for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.transactions    for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.entries         for each row execute function public.set_updated_at();

-- ---------- saldos: sempre calculados das partidas ----------

create view public.account_balances
with (security_invoker = true) as
select a.id as account_id,
       a.owner_id,
       a.environment,
       a.name,
       a.kind,
       coalesce(sum(e.amount), 0)::numeric(18, 2) as balance
from public.accounts a
left join public.entries e on e.account_id = a.id
group by a.id;

-- ---------- segurança: RLS em todas as tabelas ----------

alter table public.settings        enable row level security;
alter table public.payment_methods enable row level security;
alter table public.accounts        enable row level security;
alter table public.categories      enable row level security;
alter table public.transactions    enable row level security;
alter table public.entries         enable row level security;

alter table public.settings        force row level security;
alter table public.payment_methods force row level security;
alter table public.accounts        force row level security;
alter table public.categories      force row level security;
alter table public.transactions    force row level security;
alter table public.entries         force row level security;

create policy "dono acessa so o que e dele" on public.settings
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "dono acessa so o que e dele" on public.payment_methods
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "dono acessa so o que e dele" on public.accounts
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "dono acessa so o que e dele" on public.categories
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "dono acessa so o que e dele" on public.transactions
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "dono acessa so o que e dele" on public.entries
  for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- ---------- permissões: anon não tem nenhuma; authenticated só o necessário ----------

revoke all on public.settings, public.payment_methods, public.accounts,
              public.categories, public.transactions, public.entries,
              public.account_balances
  from public, anon, authenticated;

grant select, insert, update, delete
  on public.settings, public.payment_methods, public.accounts,
     public.categories, public.transactions, public.entries
  to authenticated;
grant select on public.account_balances to authenticated;

-- tabelas futuras também nascem sem acesso para "anon"
alter default privileges in schema public revoke all on tables from anon;

-- ---------- dados iniciais: contas, categorias e meios de pagamento ----------

create function public.bootstrap_user()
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

  if not exists (select 1 from public.accounts) then
    insert into public.accounts (environment, name, kind) values
      ('PF', 'Conta corrente',      'banco'),
      ('PF', 'Poupança',            'poupanca'),
      ('PF', 'Carteira (dinheiro)', 'carteira'),
      ('PJ', 'Conta do negócio',    'banco'),
      ('PJ', 'Caixa (dinheiro)',    'caixa');
    -- contas internas do livro-razão (não aparecem como saldo)
    insert into public.accounts (environment, name, kind)
    select e, n, 'interna'
    from unnest(array['PF', 'PJ']::public.environment[]) as e,
         unnest(array['Receitas', 'Despesas', 'Ajuste de saldo']) as n;
  end if;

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

revoke all on function public.bootstrap_user() from public, anon;
grant execute on function public.bootstrap_user() to authenticated;
revoke all on function public.check_transaction_balanced() from public, anon, authenticated;
revoke all on function public.set_updated_at() from public, anon, authenticated;
