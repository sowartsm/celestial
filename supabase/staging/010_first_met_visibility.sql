-- Celestial 2.0 STAGING ONLY. Run after 009_friend_access.sql.
begin;
do $$
begin
  if to_regprocedure('public.celestial_public_lookup(text)') is null
    or to_regprocedure('public.celestial_friend_profile(uuid,text)') is null
    or to_regclass('public.celestial_import_receipts') is null then
    raise exception 'STOP: not a prepared Celestial staging database';
  end if;
end;
$$;
-- Share only the date of the earliest active encounter in IST.
-- No encounter time, history, or fabricated date for undated players.
create or replace function public.celestial_friend_directory(p_user_id uuid,p_offset integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare rows jsonb;
begin
  if not exists(select 1 from public.workspace_members where user_id=p_user_id and role='friend') then
    return jsonb_build_object('allowed',false);
  end if;
  if p_offset is null or p_offset<0 then raise exception 'Invalid offset'; end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by d.uid),'[]'::jsonb) into rows
    from (select p.uid,p.name,p.nickname,(select to_char(min(e.occurred_at) at time zone 'Asia/Kolkata','YYYY-MM-DD') from public.encounters e where e.player_id=p.id and e.removed_at is null) as "firstMet" from public.nemesam p
      where p.deleted_at is null order by p.uid limit 500 offset p_offset) d;
  return jsonb_build_object('allowed',true,'players',rows);
end;
$$;
revoke all on function public.celestial_friend_directory(uuid,integer) from PUBLIC,anon,authenticated;
grant execute on function public.celestial_friend_directory(uuid,integer) to service_role;

create or replace function public.celestial_friend_profile(p_user_id uuid,p_uid text)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
  if not exists(select 1 from public.workspace_members where user_id=p_user_id and role='friend') then
    return jsonb_build_object('allowed',false);
  end if;
  select jsonb_build_object('uid',p.uid,'name',p.name,'nickname',p.nickname,'note',p.note,'friendNote',p."friendNote",'firstMet',(select to_char(min(e.occurred_at) at time zone 'Asia/Kolkata','YYYY-MM-DD') from public.encounters e where e.player_id=p.id and e.removed_at is null))
    into result from public.nemesam p
    where p.uid=p_uid and p.deleted_at is null;
  return jsonb_build_object('allowed',true,'player',result);
end;
$$;
revoke all on function public.celestial_friend_profile(uuid,text) from PUBLIC,anon,authenticated;
grant execute on function public.celestial_friend_profile(uuid,text) to service_role;

create or replace function public.celestial_public_lookup(p_uid text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('uid',p.uid,'name',p.name,'note',p.note,'firstMet',(select to_char(min(e.occurred_at) at time zone 'Asia/Kolkata','YYYY-MM-DD') from public.encounters e where e.player_id=p.id and e.removed_at is null))
  from public.nemesam p where p.uid=p_uid and p.deleted_at is null and p_uid ~ '^[0-9]{1,32}$';
$$;
revoke all on function public.celestial_public_lookup(text) from PUBLIC,anon,authenticated;
grant execute on function public.celestial_public_lookup(text) to service_role;
commit;
