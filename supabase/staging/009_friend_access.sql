-- Celestial 2.0 STAGING ONLY. Run after 008_encounter_management.sql.
begin;
do $$
begin
  if to_regprocedure('public.celestial_admin_directory_v3(uuid,integer)') is null
    or to_regclass('public.celestial_import_receipts') is null then
    raise exception 'STOP: not a prepared Celestial staging database';
  end if;
end;
$$;

-- Friends can read all active profiles; the database checks membership on every read.
create or replace function public.celestial_friend_directory(p_user_id uuid,p_offset integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare rows jsonb;
begin
  if not exists(select 1 from public.workspace_members where user_id=p_user_id and role='friend') then
    return jsonb_build_object('allowed',false);
  end if;
  if p_offset is null or p_offset<0 then raise exception 'Invalid offset'; end if;
  select coalesce(jsonb_agg(to_jsonb(d) order by d.uid),'[]'::jsonb) into rows
    from (select p.uid,p.name,p.nickname from public.nemesam p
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
  select jsonb_build_object('uid',p.uid,'name',p.name,'nickname',p.nickname,'note',p.note,'friendNote',p."friendNote")
    into result from public.nemesam p
    where p.uid=p_uid and p.deleted_at is null;
  return jsonb_build_object('allowed',true,'player',result);
end;
$$;
revoke all on function public.celestial_friend_profile(uuid,text) from PUBLIC,anon,authenticated;
grant execute on function public.celestial_friend_profile(uuid,text) to service_role;

-- Only this restricted admin function may read auth.users email addresses.
create or replace function public.celestial_sharing_list(p_admin_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  if not exists(select 1 from public.workspace_members where user_id=p_admin_id and role='admin') then
    raise exception 'Admin membership required' using errcode='42501';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',m.user_id,'email',u.email) order by u.email),'[]'::jsonb)
    into result from public.workspace_members m join auth.users u on u.id=m.user_id where m.role='friend';
  return result;
end;
$$;
revoke all on function public.celestial_sharing_list(uuid) from PUBLIC,anon,authenticated;
grant execute on function public.celestial_sharing_list(uuid) to service_role;

-- Enroll an existing Auth account, or revoke a friend's workspace membership.
create or replace function public.celestial_friend_member(p_admin_id uuid,p_operation text,p_email text,p_friend_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare target_id uuid; target_role text;
begin
  if not exists(select 1 from public.workspace_members where user_id=p_admin_id and role='admin') then
    raise exception 'Admin membership required' using errcode='42501';
  end if;
  if p_operation='enroll' then
    select id into target_id from auth.users where lower(email)=lower(btrim(p_email));
    if target_id is null then raise exception 'Account not found' using errcode='P0002'; end if;
    insert into public.workspace_members(user_id,role) values(target_id,'friend') on conflict(user_id) do nothing;
    select role into target_role from public.workspace_members where user_id=target_id;
    if target_role is distinct from 'friend' then raise exception 'Account is not a friend' using errcode='42501'; end if;
  elsif p_operation='revoke' then
    delete from public.workspace_members where user_id=p_friend_id and role='friend';
    if not found then raise exception 'Friend not found' using errcode='P0002'; end if;
  else raise exception 'Invalid operation';
  end if;
end;
$$;
revoke all on function public.celestial_friend_member(uuid,text,text,uuid) from PUBLIC,anon,authenticated;
grant execute on function public.celestial_friend_member(uuid,text,text,uuid) to service_role;

-- Public lookup is exact UID only, with no list or name search. No friend/private notes.
create or replace function public.celestial_public_lookup(p_uid text)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('uid',p.uid,'name',p.name,'note',p.note)
  from public.nemesam p where p.uid=p_uid and p.deleted_at is null and p_uid ~ '^[0-9]{1,32}$';
$$;
revoke all on function public.celestial_public_lookup(text) from PUBLIC,anon,authenticated;
grant execute on function public.celestial_public_lookup(text) to service_role;
commit;
