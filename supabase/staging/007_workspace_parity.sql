-- Celestial 2.0 STAGING ONLY. Run after 006_legacy_import.sql.
begin;
do $$
begin
  if to_regprocedure('public.celestial_admin_directory(uuid,integer)') is null
     or to_regclass('public.celestial_import_receipts') is null then
    raise exception 'STOP: not a prepared Celestial staging database';
  end if;
end;
$$;

-- Admin-only lightweight projections; archive rows retain their original data.
create or replace function public.celestial_directory_v2(p_uids text[])
returns table(id bigint,uid text,name text,nickname text,relationship text,origin text,tags text,
  "gameId" text,friend_status text,file text,deleted_at timestamptz,
  first_encounter timestamptz,last_encounter timestamptz,encounter_count bigint)
language sql stable security invoker set search_path='' as $$
  select p.id,p.uid,p.name,p.nickname,p.relationship,p.origin,p.tags,p."gameId",p.friend_status,p.file,p.deleted_at,
    e.first_encounter,e.last_encounter,coalesce(e.encounter_count,0)
  from public.nemesam p
  left join lateral(select min(x.occurred_at) first_encounter,max(x.occurred_at) last_encounter,count(*) encounter_count
    from public.encounters x where x.player_id=p.id) e on true
  where p_uids is null or p.uid=any(p_uids);
$$;
revoke all on function public.celestial_directory_v2(text[]) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_directory_v2(text[]) to service_role;

create or replace function public.celestial_admin_directory_v2(p_user_id uuid,p_offset integer)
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
revoke all on function public.celestial_admin_directory_v2(uuid,integer) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_admin_directory_v2(uuid,integer) to service_role;

-- Search all three note types only through the admin API; return matching UIDs, never note text.
create or replace function public.celestial_search_admin_notes(p_query text)
returns table(uid text) language sql stable security invoker set search_path='' as $$
  select p.uid from public.nemesam p where length(p_query) between 1 and 300 and
    (strpos(lower(coalesce(p.note,'')),lower(p_query))>0 or
     strpos(lower(coalesce(p."friendNote",'')),lower(p_query))>0 or
     strpos(lower(coalesce(p."privateNote",'')),lower(p_query))>0);
$$;
revoke all on function public.celestial_search_admin_notes(text) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_search_admin_notes(text) to service_role;

-- Batch changes are atomic. Archive is a timestamp, never a DELETE.
create or replace function public.celestial_workspace_batch(p_uids text[],p_operation text,p_value text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare stars text[]; custom_categories jsonb; target_category jsonb; items jsonb; n integer;
begin
  if p_uids is null or cardinality(p_uids) not between 1 and 1000 or
    cardinality(p_uids)<>(select count(distinct u) from unnest(p_uids) u) or
    exists(select 1 from unnest(p_uids) u where u !~ '^[0-9]{1,32}$') or
    p_operation is null or p_operation not in ('archive','restore','star','unstar','category-add','tag-add','tag-toggle','relationship','relationship-toggle','origin') then
    raise exception 'Invalid batch';
  end if;
  if p_operation in ('category-add','tag-add','tag-toggle','relationship','relationship-toggle','origin') and
     (p_value is null or length(btrim(p_value)) not between 1 and 500 or (p_operation like 'tag-%' and strpos(p_value,'|')>0)) then
    raise exception 'Invalid value';
  end if;
  perform 1 from public.nemesam p where p.uid=any(p_uids) order by p.id for update;
  select count(*) into n from public.nemesam p where p.uid=any(p_uids) and
    (case when p_operation='restore' then p.deleted_at is not null else p.deleted_at is null end);
  if n<>cardinality(p_uids) then raise exception 'Selected players changed'; end if;
  if p_operation='archive' then
    update public.nemesam set deleted_at=now() where uid=any(p_uids);
  elsif p_operation='restore' then
    update public.nemesam set deleted_at=null where uid=any(p_uids);
  elsif p_operation in ('tag-add','tag-toggle') then
    update public.nemesam p set tags=case
      when exists(select 1 from unnest(string_to_array(coalesce(p.tags,''),'|')) t where btrim(t)=p_value)
        then case when p_operation='tag-add' then p.tags else
          array_to_string(array(select t from unnest(string_to_array(coalesce(p.tags,''),'|')) t where btrim(t)<>p_value),'|') end
      else concat_ws('|',nullif(p.tags,''),p_value) end
      where p.uid=any(p_uids);
    if exists(select 1 from public.nemesam where uid=any(p_uids) and length(tags)>500) then raise exception 'Tags exceed limit'; end if;
  elsif p_operation in ('relationship','relationship-toggle') then
    update public.nemesam set relationship=case when p_operation='relationship-toggle' and relationship=p_value then '' else p_value end where uid=any(p_uids);
  elsif p_operation='origin' then
    update public.nemesam set origin=p_value where uid=any(p_uids);
  end if;
  insert into public.categories(id) values('main') on conflict(id) do nothing;
  select coalesce(c.starred,'{}'::text[]),coalesce(c.custom,'[]'::jsonb) into stars,custom_categories
    from public.categories c where c.id='main' for update;
  if p_operation='star' then
    stars:=array(select distinct u from unnest(stars||p_uids) u);
    update public.categories set starred=stars where id='main';
  elsif p_operation='unstar' then
    stars:=array(select u from unnest(stars) u where not(u=any(p_uids)));
    update public.categories set starred=stars where id='main';
  elsif p_operation='category-add' then
    select c into target_category from jsonb_array_elements(custom_categories) c where c->>'id'=p_value;
    if target_category is null then raise exception 'Category missing'; end if;
    target_category:=jsonb_set(target_category,'{uids}',to_jsonb(array(select distinct u from
      unnest(array(select jsonb_array_elements_text(target_category->'uids'))||p_uids) u)));
    select jsonb_agg(case when c->>'id'=p_value then target_category else c end order by ord) into custom_categories
      from jsonb_array_elements(custom_categories) with ordinality as item(c,ord);
    update public.categories set custom=custom_categories where id='main';
  end if;
  select coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb) into items from public.celestial_directory_v2(p_uids) d;
  return jsonb_build_object('players',items,'starred',to_jsonb(stars),'category',target_category);
end;
$$;
revoke all on function public.celestial_workspace_batch(text[],text,text) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_workspace_batch(text[],text,text) to service_role;
-- The earliest encounter can be corrected without rewriting its audit history.
grant update (occurred_at) on public.encounters to service_role;
create or replace function public.celestial_correct_first_encounter(p_uid text,p_previous timestamptz,p_next timestamptz)
returns void language plpgsql security invoker set search_path='' as $$
declare player_id_value bigint; encounter_id bigint; original_time timestamptz;
begin
  if p_previous is null or p_next is null or p_next>now() then raise exception 'Invalid correction'; end if;
  select id into player_id_value from public.nemesam where uid=p_uid and deleted_at is null for update;
  if player_id_value is null then raise exception 'Player missing'; end if;
  select id,occurred_at into encounter_id,original_time from public.encounters
    where player_id=player_id_value order by occurred_at,id limit 1 for update;
  if encounter_id is null or original_time is distinct from p_previous then raise exception 'Encounter changed'; end if;
  if original_time=p_next then return; end if;
  update public.encounters set occurred_at=p_next where id=encounter_id;
  insert into public.player_history(player_id,action,before_value,after_value)
    values(player_id_value,'update',jsonb_build_object('encounter_corrected',original_time),
      jsonb_build_object('encounter_corrected',p_next));
end;
$$;
revoke all on function public.celestial_correct_first_encounter(text,timestamptz,timestamptz) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_correct_first_encounter(text,timestamptz,timestamptz) to service_role;
commit;
