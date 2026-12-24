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
