-- Mi Nevera: TODO en un archivo. SQL Editor → New query → pegar → Run.
-- Sirve para un proyecto nuevo o para actualizar el que ya tienes. No borra datos.

-- Mi Nevera — plan Free de Supabase
-- SQL Editor → New query → pegar todo → Run

create extension if not exists pgcrypto;

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Mi hogar',
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'adult' check (role in ('owner', 'adult', 'guest')),
  display_name text,
  created_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  token text not null unique,
  role text not null default 'adult' check (role in ('adult', 'guest')),
  invited_by uuid not null references auth.users (id),
  expires_at timestamptz not null default (now() + interval '7 days'),
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.inventories (
  household_id uuid primary key references public.households (id) on delete cascade,
  items jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id)
);

create index if not exists household_members_user_idx on public.household_members (user_id);
create index if not exists invites_token_idx on public.invites (token);

create or replace function public.is_member(hid uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.household_members
    where household_id = hid and user_id = auth.uid()
  );
$$;

create or replace function public.member_role(hid uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role
  from public.household_members
  where household_id = hid and user_id = auth.uid()
  limit 1;
$$;

create or replace function public.on_household_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  label text;
begin
  select split_part(email, '@', 1) into label from auth.users where id = new.created_by;
  insert into public.household_members (household_id, user_id, role, display_name)
  values (new.id, new.created_by, 'owner', coalesce(label, 'Dueño'));
  insert into public.inventories (household_id, items) values (new.id, '[]'::jsonb);
  return new;
end;
$$;

drop trigger if exists trg_household_created on public.households;
create trigger trg_household_created
after insert on public.households
for each row execute procedure public.on_household_created();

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
  if p_role not in ('adult', 'guest') then
    p_role := 'adult';
  end if;
  tok := md5(random()::text || clock_timestamp()::text || p_household_id::text || auth.uid()::text);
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
  where token = p_token and accepted_at is null and expires_at > now();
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

create or replace function public.create_household(p_name text default 'Mi hogar')
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  hid uuid;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión';
  end if;
  insert into public.households (name, created_by)
  values (coalesce(nullif(trim(p_name), ''), 'Mi hogar'), auth.uid())
  returning id into hid;
  return hid;
end;
$$;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.invites enable row level security;
alter table public.inventories enable row level security;

drop policy if exists households_select on public.households;
drop policy if exists households_insert on public.households;
drop policy if exists households_update on public.households;
drop policy if exists members_select on public.household_members;
drop policy if exists members_delete_self on public.household_members;
drop policy if exists invites_select on public.invites;
drop policy if exists inventories_select on public.inventories;
drop policy if exists inventories_update on public.inventories;

create policy households_select on public.households
  for select to authenticated
  using (public.is_member(id) or created_by = auth.uid());

create policy households_insert on public.households
  for insert to authenticated
  with check (created_by = auth.uid());

create policy households_update on public.households
  for update to authenticated
  using (public.member_role(id) = 'owner')
  with check (public.member_role(id) = 'owner');

create policy members_select on public.household_members
  for select to authenticated
  using (public.is_member(household_id));

create policy members_delete_self on public.household_members
  for delete to authenticated
  using (user_id = auth.uid() and public.member_role(household_id) <> 'owner');

create policy invites_select on public.invites
  for select to authenticated
  using (public.is_member(household_id));

create policy inventories_select on public.inventories
  for select to authenticated
  using (public.is_member(household_id));

create policy inventories_update on public.inventories
  for update to authenticated
  using (public.member_role(household_id) in ('owner', 'adult'))
  with check (public.member_role(household_id) in ('owner', 'adult'));

grant usage on schema public to authenticated;
grant select, insert, update on public.households to authenticated;
grant select, delete on public.household_members to authenticated;
grant select on public.invites to authenticated;
grant select, update on public.inventories to authenticated;
grant execute on function public.is_member(uuid) to authenticated;
grant execute on function public.member_role(uuid) to authenticated;
grant execute on function public.create_invite(uuid, text) to authenticated;
grant execute on function public.accept_invite(text) to authenticated;
grant execute on function public.create_household(text) to authenticated;


-- Después de este archivo, corre también patch-menu-precios.sql (menú, precios y límite de Jarvis).

-- Mi Nevera: menú semanal, precios por tienda y límite diario de Jarvis.
-- SQL Editor → New query → pegar todo → Run. Se puede correr más de una vez.
-- No toca el inventario ni los hogares que ya existen.

create table if not exists public.kitchens (
  household_id uuid primary key references public.households (id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id)
);

alter table public.kitchens enable row level security;

drop policy if exists kitchens_select on public.kitchens;
drop policy if exists kitchens_insert on public.kitchens;
drop policy if exists kitchens_update on public.kitchens;

create policy kitchens_select on public.kitchens
  for select to authenticated
  using (public.is_member(household_id));

create policy kitchens_insert on public.kitchens
  for insert to authenticated
  with check (public.member_role(household_id) in ('owner', 'adult'));

create policy kitchens_update on public.kitchens
  for update to authenticated
  using (public.member_role(household_id) in ('owner', 'adult'))
  with check (public.member_role(household_id) in ('owner', 'adult'));

grant select, insert, update on public.kitchens to authenticated;

-- Preguntas a Jarvis por persona y día. Nadie lee ni escribe la tabla directo.
create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null,
  asked integer not null default 0,
  primary key (user_id, day)
);

alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;

create or replace function public.use_ai_quota()
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  total integer;
begin
  if auth.uid() is null then
    return false;
  end if;
  insert into public.ai_usage as u (user_id, day, asked)
  values (auth.uid(), (now() at time zone 'America/Mexico_City')::date, 1)
  on conflict (user_id, day) do update set asked = u.asked + 1
  returning asked into total;
  return total <= 60;
end;
$$;

revoke all on function public.use_ai_quota() from public, anon;
grant execute on function public.use_ai_quota() to authenticated;

notify pgrst, 'reload schema';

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

-- Jarvis sin cuenta: 15 preguntas al día por conexión y 150 entre todos.
create table if not exists public.ai_guest_usage (
  key text not null check (char_length(key) between 1 and 64),
  day date not null,
  asked integer not null default 0,
  primary key (key, day)
);

alter table public.ai_guest_usage enable row level security;
revoke all on public.ai_guest_usage from anon, authenticated;

create or replace function public.use_ai_quota_guest(p_key text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  today date := (now() at time zone 'America/Mexico_City')::date;
  mine integer;
begin
  if p_key is null or p_key !~ '^[0-9a-f]{32}$' then
    return false;
  end if;
  delete from public.ai_guest_usage where day < today;
  if (select coalesce(sum(asked), 0) from public.ai_guest_usage where day = today) >= 150 then
    return false;
  end if;
  insert into public.ai_guest_usage as g (key, day, asked)
  values (p_key, today, 1)
  on conflict (key, day) do update set asked = g.asked + 1 where g.asked < 15
  returning asked into mine;
  return mine is not null;
end;
$$;

revoke all on function public.use_ai_quota_guest(text) from public, authenticated;
grant execute on function public.use_ai_quota_guest(text) to anon;

notify pgrst, 'reload schema';
