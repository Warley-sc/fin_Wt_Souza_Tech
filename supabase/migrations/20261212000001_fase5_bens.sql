-- Fase 5: compras e bens (inventário, garantia, manutenção). Rode UMA vez no SQL Editor.
--
-- Regras:
--  * a compra de um bem é UMA despesa só: ou o bem se liga a uma despesa que já existe,
--    ou o app cria a despesa na hora. Uma despesa serve a um bem (sem registro repetido);
--  * os documentos do bem (nota, garantia) são os comprovantes da despesa ligada;
--  * valor de revenda é ESTIMATIVA sua e fica fora do patrimônio líquido padrão;
--  * vender um bem pode lançar a venda como receita na conta que recebeu.

create table public.assets (
  id                  uuid primary key default gen_random_uuid(),
  owner_id            uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment         public.environment not null,
  name                text not null check (length(btrim(name)) between 1 and 80),
  category            text check (category is null or length(category) <= 40),
  serial_number       text check (serial_number is null or length(serial_number) <= 80),
  purchase_on         date not null,
  purchase_price      numeric(18, 2) not null check (purchase_price >= 0),
  warranty_until      date,
  condition           text not null default 'bom' check (condition in ('novo', 'bom', 'regular', 'ruim')),
  resale_estimate     numeric(18, 2) check (resale_estimate is null or resale_estimate >= 0),
  notes               text check (notes is null or length(notes) <= 500),
  status              text not null default 'ativo' check (status in ('ativo', 'vendido')),
  sold_on             date,
  sold_price          numeric(18, 2) check (sold_price is null or sold_price >= 0),
  transaction_id      uuid unique,
  sale_transaction_id uuid,
  created_at          timestamptz not null default now(),
  unique (id, owner_id, environment),
  foreign key (transaction_id, owner_id, environment) references public.transactions (id, owner_id, environment) on delete set null (transaction_id),
  foreign key (sale_transaction_id, owner_id, environment) references public.transactions (id, owner_id, environment) on delete set null (sale_transaction_id)
);
create index assets_env on public.assets (environment, status);

create table public.asset_events (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  asset_id    uuid not null,
  event_on    date not null,
  kind        text not null check (kind in ('manutencao', 'observacao')),
  description text not null check (length(btrim(description)) between 1 and 200),
  cost        numeric(18, 2) check (cost is null or cost >= 0),
  created_at  timestamptz not null default now(),
  foreign key (asset_id, owner_id, environment) references public.assets (id, owner_id, environment) on delete cascade
);
create index asset_events_asset on public.asset_events (asset_id, event_on desc);

alter table public.assets enable row level security;
alter table public.assets force row level security;
alter table public.asset_events enable row level security;
alter table public.asset_events force row level security;
create policy assets_owner on public.assets
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy asset_events_owner on public.asset_events
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.assets, public.asset_events from public, anon, authenticated;
grant select, insert, delete on public.assets to authenticated;
grant update (name, category, serial_number, warranty_until, condition, resale_estimate, notes, status, sold_on, sold_price, sale_transaction_id)
  on public.assets to authenticated;
grant select, insert, delete on public.asset_events to authenticated;

create function public.save_asset(
  p_environment    public.environment,
  p_name           text,
  p_category       text,
  p_serial         text,
  p_purchase_on    date,
  p_price          numeric,
  p_warranty_until date,
  p_condition      text,
  p_resale         numeric,
  p_notes          text,
  p_transaction_id uuid default null,   -- liga a uma despesa que já existe
  p_pay_account_id uuid default null,   -- ou cria a despesa da compra agora, paga desta conta
  p_category_id    uuid default null
)
returns uuid
language plpgsql
set search_path = public
as $$
declare
  v_tx uuid := p_transaction_id;
  v_id uuid;
begin
  if p_transaction_id is not null and p_pay_account_id is not null then
    raise exception 'Escolha uma só: ligar a uma despesa existente ou criar a despesa agora.';
  end if;
  if coalesce(p_price, -1) < 0 then raise exception 'Informe o valor pago (pode ser 0).'; end if;

  if p_transaction_id is not null then
    if not exists (select 1 from public.transactions where id = p_transaction_id and environment = p_environment and kind = 'despesa') then
      raise exception 'Escolha uma despesa do mesmo ambiente (PF ou PJ).';
    end if;
    if exists (select 1 from public.assets where transaction_id = p_transaction_id) then
      raise exception 'Essa despesa já está ligada a outro bem.';
    end if;
  elsif p_pay_account_id is not null then
    if p_price <= 0 then raise exception 'Para criar a despesa, o valor pago precisa ser maior que zero.'; end if;
    if not exists (select 1 from public.accounts where id = p_pay_account_id and environment = p_environment and kind in ('banco', 'poupanca', 'carteira', 'caixa')) then
      raise exception 'Escolha uma conta ou carteira do mesmo ambiente (PF ou PJ).';
    end if;
    v_tx := public.save_transaction(
      p_environment => p_environment, p_kind => 'despesa', p_description => 'Compra: ' || btrim(p_name),
      p_occurred_on => p_purchase_on, p_amount => p_price, p_account_id => p_pay_account_id,
      p_category_id => p_category_id, p_status => 'pago');
  end if;

  insert into public.assets (environment, name, category, serial_number, purchase_on, purchase_price, warranty_until, condition, resale_estimate, notes, transaction_id)
  values (p_environment, btrim(p_name), nullif(btrim(coalesce(p_category, '')), ''), nullif(btrim(coalesce(p_serial, '')), ''), p_purchase_on, p_price,
          p_warranty_until, coalesce(p_condition, 'bom'), p_resale, nullif(btrim(coalesce(p_notes, '')), ''), v_tx)
  returning id into v_id;
  return v_id;
end;
$$;

create function public.sell_asset(
  p_asset_id   uuid,
  p_sold_on    date,
  p_price      numeric,
  p_account_id uuid default null     -- onde o dinheiro entrou; vazio = não lança receita
)
returns void
language plpgsql
set search_path = public
as $$
declare
  a      record;
  v_cat  uuid;
  v_tx   uuid;
begin
  select id, environment, name, status, purchase_on into a from public.assets where id = p_asset_id;
  if a.id is null then raise exception 'Bem não encontrado.'; end if;
  if a.status = 'vendido' then raise exception 'Este bem já foi vendido.'; end if;
  if coalesce(p_price, -1) < 0 then raise exception 'Informe o valor da venda (pode ser 0).'; end if;
  if p_sold_on is null or p_sold_on < a.purchase_on then raise exception 'A data da venda não pode ser antes da compra.'; end if;

  if p_account_id is not null then
    if p_price <= 0 then raise exception 'Para lançar a receita, o valor da venda precisa ser maior que zero.'; end if;
    if not exists (select 1 from public.accounts where id = p_account_id and environment = a.environment and kind in ('banco', 'poupanca', 'carteira', 'caixa')) then
      raise exception 'Escolha uma conta ou carteira do mesmo ambiente (PF ou PJ).';
    end if;
    select id into v_cat from public.categories
     where environment = a.environment and kind = 'receita' and parent_id is null and name = 'Venda de bens' limit 1;
    if v_cat is null then
      insert into public.categories (environment, name, kind) values (a.environment, 'Venda de bens', 'receita') returning id into v_cat;
    end if;
    v_tx := public.save_transaction(
      p_environment => a.environment, p_kind => 'receita', p_description => 'Venda: ' || a.name,
      p_occurred_on => p_sold_on, p_amount => p_price, p_account_id => p_account_id, p_category_id => v_cat, p_status => 'pago');
  end if;

  update public.assets set status = 'vendido', sold_on = p_sold_on, sold_price = p_price, sale_transaction_id = v_tx where id = a.id;
end;
$$;

revoke all on function public.save_asset(public.environment, text, text, text, date, numeric, date, text, numeric, text, uuid, uuid, uuid) from public, anon;
revoke all on function public.sell_asset(uuid, date, numeric, uuid) from public, anon;
grant execute on function public.save_asset(public.environment, text, text, text, date, numeric, date, text, numeric, text, uuid, uuid, uuid) to authenticated;
grant execute on function public.sell_asset(uuid, date, numeric, uuid) to authenticated;
