-- Celestial 2.0 STAGING ONLY. Run after 004_directory.sql.
begin;
do $$
begin
  if to_regclass('public.workspace_members') is null
     or to_regprocedure('public.celestial_directory()') is null
     or to_regprocedure('public.celestial_search_notes(text)') is null then
    raise exception 'STOP: this is not a prepared Celestial staging database.';
  end if;
end;
$$;

-- The server passes the user ID from Supabase getUser, never from browser input.
-- Both RPCs are invoker functions, executable only by the server service role.
-- Each snapshot checks membership before reading any archive data.
create or replace function public.celestial_admin_directory(p_user_id uuid,p_offset integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  items jsonb;
  stars jsonb;
  custom_categories jsonb;
  tick timestamptz := clock_timestamp();
  membership_ms numeric;
  directory_ms numeric;
  categories_ms numeric;
begin
  if not exists(select 1 from public.workspace_members
    where user_id=p_user_id and role='admin') then
    return jsonb_build_object('allowed',false);
  end if;
  membership_ms := extract(epoch from clock_timestamp()-tick)*1000;
  if p_offset is null or p_offset<0 then
    raise exception 'Invalid directory offset';
  end if;
  tick := clock_timestamp();
  select coalesce(jsonb_agg(to_jsonb(d) order by d.id),'[]'::jsonb) into items
  from (select * from public.celestial_directory() order by id limit 1000 offset p_offset) d;
  directory_ms := extract(epoch from clock_timestamp()-tick)*1000;
  tick := clock_timestamp();
  select to_jsonb(c.starred),c.custom into stars,custom_categories
  from public.categories c where c.id='main';
  categories_ms := extract(epoch from clock_timestamp()-tick)*1000;
  return jsonb_build_object('allowed',true,'players',items,
    'membership_ms',membership_ms,'directory_ms',directory_ms,'categories_ms',categories_ms,
    'starred',coalesce(stars,'[]'::jsonb),'custom',coalesce(custom_categories,'[]'::jsonb));
end;
$$;
revoke all on function public.celestial_admin_directory(uuid,integer) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_admin_directory(uuid,integer) to service_role;

-- The temporary staging connection screen needs only three counts.
create or replace function public.celestial_admin_stats(p_user_id uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  tick timestamptz := clock_timestamp();
  membership_ms numeric;
  counts jsonb;
begin
  if not exists(select 1 from public.workspace_members
    where user_id=p_user_id and role='admin') then
    return jsonb_build_object('allowed',false);
  end if;
  membership_ms := extract(epoch from clock_timestamp()-tick)*1000;
  tick := clock_timestamp();
  counts := jsonb_build_object('allowed',true,
    'players',(select count(*) from public.nemesam where deleted_at is null),
    'encounters',(select count(*) from public.encounters),
    'history',(select count(*) from public.player_history));
  return counts || jsonb_build_object('membership_ms',membership_ms,'stats_ms',extract(epoch from clock_timestamp()-tick)*1000);
end;
$$;
revoke all on function public.celestial_admin_stats(uuid) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_admin_stats(uuid) to service_role;
commit;
