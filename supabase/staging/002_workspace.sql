-- Celestial 2.0 STAGING ONLY. Run after 001_schema.sql.
begin;
do $$
begin
  if to_regclass('public.workspace_members') is null
     or to_regclass('public.encounters') is null
     or to_regclass('public.player_history') is null then
    raise exception 'STOP: this is not a Celestial staging database.';
  end if;
end;
$$;

-- A player and the initial encounter are committed or rolled back together.
create or replace function public.celestial_add_player(p_uid text, p_name text, p_relationship text)
returns void language plpgsql set search_path = '' as $$
declare new_id bigint;
begin
  insert into public.nemesam(uid, name, relationship)
  values (p_uid, p_name, p_relationship) returning id into new_id;
  insert into public.encounters(player_id, occurred_at, source)
  values (new_id, now(), 'manual');
end;
$$;
revoke all on function public.celestial_add_player(text,text,text) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_add_player(text,text,text) to service_role;

-- Row locking keeps concurrent star updates from overwriting one another.
create or replace function public.celestial_toggle_star(p_uid text)
returns void language plpgsql set search_path = '' as $$
declare current_stars text[];
begin
  if not exists (select 1 from public.nemesam where uid=p_uid and deleted_at is null) then
    raise exception 'Player not found';
  end if;
  insert into public.categories(id) values ('main') on conflict (id) do nothing;
  select coalesce(starred, '{}'::text[]) into current_stars
    from public.categories where id='main' for update;
  update public.categories
    set starred = case when p_uid = any(current_stars) then array_remove(current_stars,p_uid)
      else array_append(current_stars,p_uid) end
    where id='main';
end;
$$;
revoke all on function public.celestial_toggle_star(text) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_toggle_star(text) to service_role;
commit;
