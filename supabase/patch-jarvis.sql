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
