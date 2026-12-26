-- Celestial 2.0 STAGING ONLY. Apply after 011. No player data is changed.
begin;
do $$
begin
  if to_regprocedure('public.celestial_admin_directory_v3(uuid,integer)') is null
    or to_regprocedure('public.celestial_permanently_delete_player(uuid,text,text,timestamptz)') is null
    or to_regclass('public.celestial_import_receipts') is null then
    raise exception 'STOP: not a prepared Celestial staging database';
  end if;
end;
$$;

-- One SQL snapshot for membership and the complete selected profile.
-- Service role only, never directly callable from public/friend browser roles.
create or replace function public.celestial_admin_profile_v1(p_user_id uuid,p_uid text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare
  player_record jsonb;
  target_id bigint;
  encounter_rows jsonb;
  history_rows jsonb;
  stars jsonb;
begin
  if not exists(select 1 from public.workspace_members where user_id=p_user_id and role='admin') then
    return jsonb_build_object('allowed',false);
  end if;
  if p_uid is null or p_uid !~ '^[0-9]{1,32}$' then
    raise exception 'Invalid UID';
  end if;
  select p.id,to_jsonb(p) into target_id,player_record from public.nemesam p where p.uid=p_uid;
  if not found then return jsonb_build_object('allowed',true,'record',null); end if;
  select coalesce(jsonb_agg(to_jsonb(e) order by e.id),'[]'::jsonb) into encounter_rows
    from public.encounters e where e.player_id=target_id;
  select coalesce(jsonb_agg(to_jsonb(h) order by h.id),'[]'::jsonb) into history_rows
    from public.player_history h where h.player_id=target_id;
  select case when exists(select 1 from public.categories c where c.id='main' and p_uid=any(c.starred))
    then jsonb_build_array(p_uid) else '[]'::jsonb end into stars;
  return jsonb_build_object('allowed',true,'record',player_record,'encounters',encounter_rows,'history',history_rows,'starred',stars);
end;
$$;
revoke all on function public.celestial_admin_profile_v1(uuid,text) from PUBLIC,anon,authenticated;
grant execute on function public.celestial_admin_profile_v1(uuid,text) to service_role;
commit;
