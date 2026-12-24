-- Mi Nevera: refuerzo de seguridad. Se puede correr más de una vez y no borra datos.

-- 1. Sin cuenta no se toca ninguna tabla. Con cuenta, solo lo que la app necesita.
revoke all on public.households, public.household_members, public.invites, public.inventories, public.kitchens, public.ai_usage from anon, authenticated;
grant select, insert (name, created_by), update (name) on public.households to authenticated;
grant select, delete on public.household_members to authenticated;
grant select on public.invites to authenticated;
grant select, update (items, updated_at, updated_by) on public.inventories to authenticated;
grant select, insert (household_id, data, updated_at, updated_by), update (data, updated_at, updated_by) on public.kitchens to authenticated;

-- 2. Una visita podía leer las invitaciones de familia y usarlas para obtener permiso de edición.
drop policy if exists invites_select on public.invites;
create policy invites_select on public.invites
  for select to authenticated
  using (public.member_role(household_id) in ('owner', 'adult'));

-- 3. El dueño puede quitar a alguien del hogar.
drop policy if exists members_delete_owner on public.household_members;
create policy members_delete_owner on public.household_members
  for delete to authenticated
  using (public.member_role(household_id) = 'owner' and user_id <> auth.uid());

-- 4. La base pone la hora y quién guardó; el teléfono no puede falsearlos.
create or replace function public.stamp_change()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := clock_timestamp();
  new.updated_by := auth.uid();
  return new;
end;
$$;

drop trigger if exists trg_inventories_stamp on public.inventories;
create trigger trg_inventories_stamp before update on public.inventories
for each row execute procedure public.stamp_change();
drop trigger if exists trg_kitchens_stamp on public.kitchens;
create trigger trg_kitchens_stamp before insert or update on public.kitchens
for each row execute procedure public.stamp_change();

-- 5. Tope de tamaño, para que nadie llene la base.
alter table public.inventories drop constraint if exists inventories_size;
alter table public.inventories add constraint inventories_size
  check (jsonb_typeof(items) = 'array' and octet_length(items::text) < 1000000) not valid;
alter table public.kitchens drop constraint if exists kitchens_size;
alter table public.kitchens add constraint kitchens_size
  check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 1000000) not valid;
alter table public.households drop constraint if exists households_name_size;
alter table public.households add constraint households_name_size
  check (char_length(name) between 1 and 80) not valid;

-- 6. Invitaciones imposibles de adivinar, de un solo uso aunque dos personas la abran a la vez.
create or replace function public.create_invite(p_household_id uuid, p_role text default 'adult')
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  r text;
  tok text;
begin
  r := public.member_role(p_household_id);
  if r is null or r = 'guest' then
    raise exception 'No puedes invitar a este hogar';
  end if;
  if p_role is null or p_role not in ('adult', 'guest') then
    p_role := 'guest';
  end if;
  delete from public.invites where household_id = p_household_id and accepted_at is null and expires_at < now();
  if (select count(*) from public.invites where household_id = p_household_id and accepted_at is null) >= 20 then
    raise exception 'Hay demasiadas invitaciones pendientes. Espera a que venzan';
  end if;
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.invites (household_id, token, role, invited_by)
  values (p_household_id, tok, p_role, auth.uid());
  return tok;
end;
$$;

create or replace function public.accept_invite(p_token text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invites%rowtype;
  label text;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión';
  end if;
  select * into inv
  from public.invites
  where token = p_token and accepted_at is null and expires_at > now()
  for update;
  if not found then
    raise exception 'Invitación inválida o caducada';
  end if;
  if exists (
    select 1 from public.household_members
    where household_id = inv.household_id and user_id = auth.uid()
  ) then
    return inv.household_id;
  end if;
  select split_part(email, '@', 1) into label from auth.users where id = auth.uid();
  insert into public.household_members (household_id, user_id, role, display_name)
  values (inv.household_id, auth.uid(), inv.role, coalesce(label, 'Familiar'));
  update public.invites set accepted_at = now() where id = inv.id;
  return inv.household_id;
end;
$$;

-- 7. Nadie crea hogares sin límite.
create or replace function public.limit_households()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.households where created_by = new.created_by) >= 5 then
    raise exception 'Ya tienes 5 hogares';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_household_limit on public.households;
create trigger trg_household_limit before insert on public.households
for each row execute procedure public.limit_households();

-- 8. Las funciones con permisos altos solo responden a cuentas con sesión.
revoke all on function public.is_member(uuid), public.member_role(uuid), public.create_invite(uuid, text),
  public.accept_invite(text), public.create_household(text), public.use_ai_quota(),
  public.on_household_created(), public.limit_households(), public.stamp_change() from public, anon, authenticated;
grant execute on function public.is_member(uuid), public.member_role(uuid), public.create_invite(uuid, text),
  public.accept_invite(text), public.create_household(text), public.use_ai_quota() to authenticated;

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke all on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;

notify pgrst, 'reload schema';
