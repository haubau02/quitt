-- Einmal komplett im Supabase SQL Editor ausführen.
-- Die Tabellen sind von außen gesperrt. Zugriff geht nur über die Funktionen
-- unten und nur mit dem geheimen Team-Code aus dem Einladungslink.
create table if not exists public.team (
  only_one boolean primary key default true check (only_one),
  code_hash text not null
);
create table if not exists public.items (
  id text primary key check (length(id) < 100),
  kind text not null check (kind in ('member', 'entry', 'payout', 'day')),
  data jsonb not null check (length(data::text) < 2000)
);
alter table public.team enable row level security;
alter table public.items enable row level security;
revoke all on public.team, public.items from anon, authenticated;

create or replace function public.check_code(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.team
    where code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex')) then
    raise exception 'Falscher Team-Code';
  end if;
end $$;

-- Klappt genau einmal: Danach ist das Team vergeben.
create or replace function public.create_team(p_code text, p_members jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if length(p_code) < 32 then raise exception 'Code zu kurz'; end if;
  if exists (select 1 from public.team) then raise exception 'Team existiert schon'; end if;
  insert into public.team (code_hash) values (encode(sha256(convert_to(p_code, 'UTF8')), 'hex'));
  insert into public.items select x->>'id', 'member', x->'data' from jsonb_array_elements(p_members) x;
end $$;

create or replace function public.pull(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.check_code(p_code);
  return (select coalesce(jsonb_agg(to_jsonb(i) order by i.id), '[]') from public.items i);
end $$;

create or replace function public.put_item(p_code text, p_id text, p_kind text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.check_code(p_code);
  insert into public.items values (p_id, p_kind, p_data)
  on conflict (id) do update set data = excluded.data where items.kind = excluded.kind;
end $$;

create or replace function public.remove_item(p_code text, p_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.check_code(p_code);
  delete from public.items where id = p_id and kind <> 'member';
end $$;

revoke execute on function public.check_code(text) from public, anon, authenticated;
grant execute on function public.create_team(text, jsonb), public.pull(text),
  public.put_item(text, text, text, jsonb), public.remove_item(text, text) to anon;
