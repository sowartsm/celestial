-- Celestial 2.0 STAGING ONLY. Run after 007_workspace_parity.sql.
begin;
do $$
begin
  if to_regprocedure('public.celestial_admin_directory_v2(uuid,integer)') is null
     or to_regclass('public.celestial_import_receipts') is null then
    raise exception 'STOP: not a prepared Celestial staging database';
  end if;
end;
$$;
-- Soft remove, not DELETE; original log timestamps stay immutable after edits.
alter table public.encounters add column if not exists original_occurred_at timestamptz;
alter table public.encounters add column if not exists removed_at timestamptz;
grant update (original_occurred_at,removed_at,occurred_at) on public.encounters to service_role;
create index if not exists encounters_active_player_time_idx on public.encounters(player_id,occurred_at desc) where removed_at is null;

create or replace function public.celestial_directory_v2(p_uids text[])
returns table(id bigint,uid text,name text,nickname text,relationship text,origin text,tags text,
  "gameId" text,friend_status text,file text,deleted_at timestamptz,
  first_encounter timestamptz,last_encounter timestamptz,encounter_count bigint)
language sql stable security invoker set search_path='' as $$
  select p.id,p.uid,p.name,p.nickname,p.relationship,p.origin,p.tags,p."gameId",p.friend_status,p.file,p.deleted_at,
    e.first_encounter,e.last_encounter,coalesce(e.encounter_count,0)
  from public.nemesam p
  left join lateral(select min(x.occurred_at) first_encounter,max(x.occurred_at) last_encounter,count(*) encounter_count
    from public.encounters x where x.player_id=p.id and x.removed_at is null) e on true
  where p_uids is null or p.uid=any(p_uids);
$$;
revoke all on function public.celestial_directory_v2(text[]) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_directory_v2(text[]) to service_role;

create or replace function public.celestial_admin_directory_v3(p_user_id uuid,p_offset integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare items jsonb; stars jsonb; custom_categories jsonb;
  tick timestamptz:=clock_timestamp(); membership_ms numeric; directory_ms numeric; categories_ms numeric;
begin
  if not exists(select 1 from public.workspace_members where user_id=p_user_id and role='admin') then
    return jsonb_build_object('allowed',false);
  end if;
  membership_ms:=extract(epoch from clock_timestamp()-tick)*1000;
  if p_offset is null or p_offset<0 then raise exception 'Invalid offset'; end if;
  tick:=clock_timestamp();
  select coalesce(jsonb_agg(to_jsonb(d) order by d.id),'[]'::jsonb) into items
    from (select * from public.celestial_directory_v2(null) order by id limit 1000 offset p_offset) d;
  directory_ms:=extract(epoch from clock_timestamp()-tick)*1000;
  tick:=clock_timestamp();
  select to_jsonb(c.starred),c.custom into stars,custom_categories from public.categories c where c.id='main';
  categories_ms:=extract(epoch from clock_timestamp()-tick)*1000;
  return jsonb_build_object('allowed',true,'players',items,'starred',coalesce(stars,'[]'::jsonb),
    'custom',coalesce(custom_categories,'[]'::jsonb),'membership_ms',membership_ms,'directory_ms',directory_ms,'categories_ms',categories_ms);
end;
$$;
revoke all on function public.celestial_admin_directory_v3(uuid,integer) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_admin_directory_v3(uuid,integer) to service_role;

-- Update the exact encounter selected; require its original visible timestamp.
-- Row locks and a single transaction prevent lost updates or missing audit entries.
create or replace function public.celestial_change_encounter(p_uid text,p_encounter_id bigint,p_previous timestamptz,p_operation text,p_next timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare player_id_value bigint; original_time timestamptz;
begin
  if p_encounter_id is null or p_previous is null or p_operation is null or p_operation not in ('edit','remove') or
    (p_operation='edit' and (p_next is null or p_next>now())) then raise exception 'Invalid encounter change'; end if;
  select id into player_id_value from public.nemesam where uid=p_uid and deleted_at is null for update;
  if player_id_value is null then raise exception 'Player missing'; end if;
  select occurred_at into original_time from public.encounters
    where id=p_encounter_id and player_id=player_id_value and removed_at is null for update;
  if original_time is null or original_time is distinct from p_previous then raise exception 'Encounter changed'; end if;
  if p_operation='edit' then
    if original_time=p_next then return; end if;
    update public.encounters set original_occurred_at=coalesce(original_occurred_at,occurred_at),occurred_at=p_next
      where id=p_encounter_id;
  else
    update public.encounters set removed_at=now() where id=p_encounter_id;
  end if;
  insert into public.player_history(player_id,action,before_value,after_value)
    values(player_id_value,'update',jsonb_build_object('encounter_id',p_encounter_id,'encounter_at',original_time),
      jsonb_build_object('encounter_id',p_encounter_id,'encounter_at',case when p_operation='edit' then p_next else original_time end,'encounter_event',p_operation));
end;
$$;
revoke all on function public.celestial_change_encounter(text,bigint,timestamptz,text,timestamptz) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_change_encounter(text,bigint,timestamptz,text,timestamptz) to service_role;
-- The old first-only correction function is superseded by ID-specific management.
revoke execute on function public.celestial_correct_first_encounter(text,timestamptz,timestamptz) from service_role;
commit;
