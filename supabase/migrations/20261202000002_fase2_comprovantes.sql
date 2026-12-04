-- Fase 2 (parte 2): comprovantes (fotos/PDF ligados a lançamentos) e exclusão em lote.
-- Rode UMA vez no SQL Editor do Supabase.

-- ---------- tabela de anexos ----------
create table public.attachments (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  environment    public.environment not null,
  transaction_id uuid not null,
  path           text not null unique,
  file_name      text not null check (length(file_name) between 1 and 200),
  mime_type      text not null check (mime_type in ('image/png', 'image/jpeg', 'application/pdf')),
  size_bytes     integer not null check (size_bytes between 1 and 2097152),
  created_at     timestamptz not null default now(),
  -- garante mesmo dono e mesmo ambiente (PF/PJ) do lançamento; apagar o lançamento apaga o anexo
  foreign key (transaction_id, owner_id, environment)
    references public.transactions (id, owner_id, environment) on delete cascade,
  -- o arquivo precisa ficar na pasta do próprio dono
  check (split_part(path, '/', 1) = owner_id::text)
);
create index attachments_tx on public.attachments (transaction_id);
create index attachments_env_created on public.attachments (environment, created_at desc);

alter table public.attachments enable row level security;
alter table public.attachments force row level security;
create policy attachments_owner on public.attachments
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.attachments from public, anon, authenticated;
grant select, insert, delete on public.attachments to authenticated;

-- ---------- bucket privado de arquivos ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('receipts', 'receipts', false, 2097152, array['image/png', 'image/jpeg', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = 2097152,
      allowed_mime_types = array['image/png', 'image/jpeg', 'application/pdf'];

-- cada pessoa só enxerga/grava/apaga dentro da pasta com o próprio id
create policy receipts_select on storage.objects for select to authenticated
  using (bucket_id = 'receipts' and split_part(name, '/', 1) = (select auth.uid())::text);
create policy receipts_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'receipts' and split_part(name, '/', 1) = (select auth.uid())::text);
create policy receipts_delete on storage.objects for delete to authenticated
  using (bucket_id = 'receipts' and split_part(name, '/', 1) = (select auth.uid())::text);

-- ---------- exclusão em lote ----------
-- Apaga os lançamentos (e o outro lado de transferências) e devolve os caminhos
-- dos comprovantes, para o app remover os arquivos do armazenamento.
create function public.delete_transactions(p_ids uuid[])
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

  delete from public.transactions where id = any (v_all);
  return v_paths;
end;
$$;

revoke all on function public.delete_transactions(uuid[]) from public, anon;
grant execute on function public.delete_transactions(uuid[]) to authenticated;
