-- =====================================================================
-- OPCIONAL (recomendado): trava de um único usuário
--
-- O app é só para você. Mesmo com o cadastro público desligado no painel,
-- esta trava impede, no próprio banco, que exista um segundo usuário.
-- Pode rodar antes ou depois de criar o seu usuário: ela só barra os próximos.
--
-- Para desfazer um dia:  drop trigger so_um_usuario on auth.users;
-- =====================================================================

create function public.so_um_usuario()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from auth.users) then
    raise exception 'Este app aceita um único usuário.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.so_um_usuario() from public, anon, authenticated;

create trigger so_um_usuario
  before insert on auth.users
  for each row execute function public.so_um_usuario();
