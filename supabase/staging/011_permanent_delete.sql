-- Celestial 2.0 STAGING ONLY. Apply after 010. No records are deleted by this migration.
begin;
do $$
begin
  if to_regprocedure('public.celestial_friend_profile(uuid,text)') is null
    or to_regclass('public.celestial_import_receipts') is null
    or to_regclass('public.player_history') is null then
    raise exception 'STOP: not a prepared Celestial staging database';
  end if;
end;
$$;

-- Deliberately narrow privileged function; no direct DELETE grants to API roles.
create or replace function public.celestial_permanently_delete_player(
  p_admin_id uuid,p_uid text,p_confirmation text,p_archived_at timestamptz
)
returns void language plpgsql security definer set search_path='' as $$
declare target_id bigint;
begin
  if not exists(select 1 from public.workspace_members where user_id=p_admin_id and role='admin') then
    raise exception 'Admin membership required' using errcode='42501';
  end if;
  if p_uid is null or p_uid !~ '^[0-9]{1,32}$'
    or p_confirmation is distinct from p_uid or p_archived_at is null then
    raise exception 'Invalid deletion confirmation' using errcode='22023';
  end if;
  -- Compare the confirmed archived version, and lock the row against restore.
  select id into target_id from public.nemesam
    where uid=p_uid and deleted_at=p_archived_at for update;
  if not found then raise exception 'Archived profile changed or missing' using errcode='P0002'; end if;

  -- Keep unrelated categories and members intact; serialize with category writes.
  update public.categories c set
    starred=array_remove(c.starred,p_uid),
    custom=case when jsonb_typeof(c.custom)='array' then
      (select coalesce(jsonb_agg(
        case when jsonb_typeof(item->'uids')='array' then
          jsonb_set(item,'{uids}',(select coalesce(jsonb_agg(member order by member_ord),'[]'::jsonb)
            from jsonb_array_elements(item->'uids') with ordinality as members(member,member_ord)
            where member<>to_jsonb(p_uid)))
        else item end order by ord),'[]'::jsonb)
       from jsonb_array_elements(c.custom) with ordinality as items(item,ord))
      else c.custom end
    where c.id='main';

  delete from public.encounters where player_id=target_id;
  delete from public.player_history where player_id=target_id;
  delete from public.nemesam where id=target_id;
end;
$$;
revoke all on function public.celestial_permanently_delete_player(uuid,text,text,timestamptz) from PUBLIC,anon,authenticated;
grant execute on function public.celestial_permanently_delete_player(uuid,text,text,timestamptz) to service_role;
commit;
