-- Fase 2 (parte 3): orçamentos mensais por categoria e regra de 2 níveis nas categorias.
-- Rode UMA vez no SQL Editor do Supabase.

create table public.budgets (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment public.environment not null,
  category_id uuid not null,
  amount      numeric(18, 2) not null check (amount > 0),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (owner_id, category_id),
  -- a categoria precisa ser do mesmo dono e do mesmo ambiente (PF/PJ)
  foreign key (category_id, owner_id, environment)
    references public.categories (id, owner_id, environment) on delete cascade
);

-- orçamento só para categoria principal de despesa
create function public.check_budget_category() returns trigger
language plpgsql set search_path = public as $$
begin
  if not exists (select 1 from public.categories c
                 where c.id = new.category_id and c.kind = 'despesa' and c.parent_id is null) then
    raise exception 'Orçamento só vale para categoria principal de despesa.';
  end if;
  return new;
end $$;
create trigger budgets_check before insert or update on public.budgets
  for each row execute function public.check_budget_category();
create trigger set_updated_at before update on public.budgets
  for each row execute function public.set_updated_at();

-- categorias: no máximo 2 níveis e a subcategoria segue o tipo do pai
create function public.check_category_levels() returns trigger
language plpgsql set search_path = public as $$
declare p record;
begin
  if new.parent_id is not null then
    select parent_id, kind into p from public.categories where id = new.parent_id;
    if p.parent_id is not null then
      raise exception 'Subcategoria não pode ter subcategoria.';
    end if;
    if p.kind <> new.kind then
      raise exception 'A subcategoria precisa ser do mesmo tipo da categoria principal.';
    end if;
    if exists (select 1 from public.categories where parent_id = new.id) then
      raise exception 'Esta categoria já tem subcategorias.';
    end if;
  end if;
  return new;
end $$;
create trigger categories_levels before insert or update on public.categories
  for each row execute function public.check_category_levels();

alter table public.budgets enable row level security;
alter table public.budgets force row level security;
create policy budgets_owner on public.budgets
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
revoke all on public.budgets from public, anon, authenticated;
grant select, insert, update, delete on public.budgets to authenticated;
revoke all on function public.check_budget_category(), public.check_category_levels() from public, anon, authenticated;
