-- Celestial 2.0 STAGING ONLY. Apply after 012_fast_profile.sql.
begin;
do $$
begin
  if to_regprocedure('public.celestial_admin_profile_v1(uuid,text)') is null
     or to_regclass('public.celestial_import_receipts') is null then
    raise exception 'STOP: not a prepared Celestial staging database';
  end if;
end;
$$;
alter table public.nemesam add column if not exists gender text not null default '';
-- Transfer only explicit standalone M/F tokens, including archived players.
-- Keep both as a reviewable conflict; never infer gender from names.
with tokens as (
  select p.id,
    bool_or(lower(regexp_replace(t.value,'^[[:space:]]+|[[:space:]]+='m') as male,
    bool_or(lower(btrim(t.value))='f') as female,
    coalesce(string_agg(t.value,'|' order by t.ord) filter (where lower(btrim(t.value)) not in ('m','f')),'') as other_tags
  from public.nemesam p
  cross join lateral unnest(string_to_array(coalesce(p.tags,''),'|')) with ordinality as t(value,ord)
  group by p.id
)
update public.nemesam p set
  gender=case
    when (t.male or p.gender='M') and (t.female or p.gender='F') or p.gender='both' then 'both'
    when t.male or p.gender='M' then 'M'
    when t.female or p.gender='F' then 'F'
    else p.gender end,
  tags=t.other_tags
from tokens t where p.id=t.id and (t.male or t.female);
do $$
begin
  if not exists(select 1 from pg_constraint where conrelid='public.nemesam'::regclass and conname='celestial_gender_allowed') then
    alter table public.nemesam add constraint celestial_gender_allowed check (gender in ('','M','F','both'));
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.nemesam'::regclass and conname='celestial_tags_no_gender') then
    alter table public.nemesam add constraint celestial_tags_no_gender check (coalesce(tags,'') !~* '(^|[|])[[:space:]]*[mf][[:space:]]*([|]|$)');
  end if;
end;
$$;
grant select (gender), update (gender) on public.nemesam to service_role;
create or replace function public.celestial_directory_v3(p_uids text[])
returns table(id bigint,uid text,name text,nickname text,relationship text,origin text,gender text,tags text,
  "gameId" text,friend_status text,file text,deleted_at timestamptz,
  first_encounter timestamptz,last_encounter timestamptz,encounter_count bigint)
language sql stable security invoker set search_path='' as $$
  select p.id,p.uid,p.name,p.nickname,p.relationship,p.origin,p.gender,p.tags,p."gameId",p.friend_status,p.file,p.deleted_at,
    e.first_encounter,e.last_encounter,coalesce(e.encounter_count,0)
  from public.nemesam p
  left join lateral(select min(x.occurred_at) first_encounter,max(x.occurred_at) last_encounter,count(*) encounter_count
    from public.encounters x where x.player_id=p.id and x.removed_at is null) e on true
  where p_uids is null or p.uid=any(p_uids);
$$;
revoke all on function public.celestial_directory_v3(text[]) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_directory_v3(text[]) to service_role;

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
    from (select * from public.celestial_directory_v3(null) order by id limit 1000 offset p_offset) d;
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


create or replace function public.celestial_workspace_batch(p_uids text[],p_operation text,p_value text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare stars text[]; custom_categories jsonb; target_category jsonb; items jsonb; n integer;
begin
  if p_uids is null or cardinality(p_uids) not between 1 and 1000 or
    cardinality(p_uids)<>(select count(distinct u) from unnest(p_uids) u) or
    exists(select 1 from unnest(p_uids) u where u !~ '^[0-9]{1,32}$') or
    p_operation is null or p_operation not in ('archive','restore','star','unstar','category-add','tag-add','tag-toggle','relationship','relationship-toggle','origin','gender') then
    raise exception 'Invalid batch';
  end if;
  if p_operation in ('category-add','tag-add','tag-toggle','relationship','relationship-toggle','origin') and
     (p_value is null or length(btrim(p_value)) not between 1 and 500 or (p_operation like 'tag-%' and strpos(p_value,'|')>0)) then
    raise exception 'Invalid value';
  end if;
  if (p_operation='gender' and (p_value is null or p_value not in ('M','F','clear'))) or
    (p_operation like 'tag-%' and lower(btrim(p_value)) in ('m','f')) then
    raise exception 'Invalid gender or reserved tag';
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
  elsif p_operation='gender' then
    update public.nemesam set gender=case when p_value='clear' then '' else p_value end where uid=any(p_uids);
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
  select coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb) into items from public.celestial_directory_v3(p_uids) d;
  return jsonb_build_object('players',items,'starred',to_jsonb(stars),'category',target_category);
end;
$$;
revoke all on function public.celestial_workspace_batch(text[],text,text) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_workspace_batch(text[],text,text) to service_role;

commit;
,'','g'))='m') as male,
    bool_or(lower(regexp_replace(t.value,'^[[:space:]]+|[[:space:]]+='f') as female,
    coalesce(string_agg(t.value,'|' order by t.ord) filter (where lower(btrim(t.value)) not in ('m','f')),'') as other_tags
  from public.nemesam p
  cross join lateral unnest(string_to_array(coalesce(p.tags,''),'|')) with ordinality as t(value,ord)
  group by p.id
)
update public.nemesam p set
  gender=case
    when (t.male or p.gender='M') and (t.female or p.gender='F') or p.gender='both' then 'both'
    when t.male or p.gender='M' then 'M'
    when t.female or p.gender='F' then 'F'
    else p.gender end,
  tags=t.other_tags
from tokens t where p.id=t.id and (t.male or t.female);
do $$
begin
  if not exists(select 1 from pg_constraint where conrelid='public.nemesam'::regclass and conname='celestial_gender_allowed') then
    alter table public.nemesam add constraint celestial_gender_allowed check (gender in ('','M','F','both'));
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.nemesam'::regclass and conname='celestial_tags_no_gender') then
    alter table public.nemesam add constraint celestial_tags_no_gender check (coalesce(tags,'') !~* '(^|[|])[[:space:]]*[mf][[:space:]]*([|]|$)');
  end if;
end;
$$;
grant select (gender), update (gender) on public.nemesam to service_role;
create or replace function public.celestial_directory_v3(p_uids text[])
returns table(id bigint,uid text,name text,nickname text,relationship text,origin text,gender text,tags text,
  "gameId" text,friend_status text,file text,deleted_at timestamptz,
  first_encounter timestamptz,last_encounter timestamptz,encounter_count bigint)
language sql stable security invoker set search_path='' as $$
  select p.id,p.uid,p.name,p.nickname,p.relationship,p.origin,p.gender,p.tags,p."gameId",p.friend_status,p.file,p.deleted_at,
    e.first_encounter,e.last_encounter,coalesce(e.encounter_count,0)
  from public.nemesam p
  left join lateral(select min(x.occurred_at) first_encounter,max(x.occurred_at) last_encounter,count(*) encounter_count
    from public.encounters x where x.player_id=p.id and x.removed_at is null) e on true
  where p_uids is null or p.uid=any(p_uids);
$$;
revoke all on function public.celestial_directory_v3(text[]) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_directory_v3(text[]) to service_role;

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
    from (select * from public.celestial_directory_v3(null) order by id limit 1000 offset p_offset) d;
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


create or replace function public.celestial_workspace_batch(p_uids text[],p_operation text,p_value text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare stars text[]; custom_categories jsonb; target_category jsonb; items jsonb; n integer;
begin
  if p_uids is null or cardinality(p_uids) not between 1 and 1000 or
    cardinality(p_uids)<>(select count(distinct u) from unnest(p_uids) u) or
    exists(select 1 from unnest(p_uids) u where u !~ '^[0-9]{1,32}$') or
    p_operation is null or p_operation not in ('archive','restore','star','unstar','category-add','tag-add','tag-toggle','relationship','relationship-toggle','origin','gender') then
    raise exception 'Invalid batch';
  end if;
  if p_operation in ('category-add','tag-add','tag-toggle','relationship','relationship-toggle','origin') and
     (p_value is null or length(btrim(p_value)) not between 1 and 500 or (p_operation like 'tag-%' and strpos(p_value,'|')>0)) then
    raise exception 'Invalid value';
  end if;
  if (p_operation='gender' and (p_value is null or p_value not in ('M','F','clear'))) or
    (p_operation like 'tag-%' and lower(btrim(p_value)) in ('m','f')) then
    raise exception 'Invalid gender or reserved tag';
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
  elsif p_operation='gender' then
    update public.nemesam set gender=case when p_value='clear' then '' else p_value end where uid=any(p_uids);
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
  select coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb) into items from public.celestial_directory_v3(p_uids) d;
  return jsonb_build_object('players',items,'starred',to_jsonb(stars),'category',target_category);
end;
$$;
revoke all on function public.celestial_workspace_batch(text[],text,text) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_workspace_batch(text[],text,text) to service_role;

commit;
,'','g'))='f') as female,
    coalesce(string_agg(t.value,'|' order by t.ord) filter (where lower(regexp_replace(t.value,'^[[:space:]]+|[[:space:]]+ not in ('m','f')),'') as other_tags
  from public.nemesam p
  cross join lateral unnest(string_to_array(coalesce(p.tags,''),'|')) with ordinality as t(value,ord)
  group by p.id
)
update public.nemesam p set
  gender=case
    when (t.male or p.gender='M') and (t.female or p.gender='F') or p.gender='both' then 'both'
    when t.male or p.gender='M' then 'M'
    when t.female or p.gender='F' then 'F'
    else p.gender end,
  tags=t.other_tags
from tokens t where p.id=t.id and (t.male or t.female);
do $$
begin
  if not exists(select 1 from pg_constraint where conrelid='public.nemesam'::regclass and conname='celestial_gender_allowed') then
    alter table public.nemesam add constraint celestial_gender_allowed check (gender in ('','M','F','both'));
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.nemesam'::regclass and conname='celestial_tags_no_gender') then
    alter table public.nemesam add constraint celestial_tags_no_gender check (coalesce(tags,'') !~* '(^|[|])[[:space:]]*[mf][[:space:]]*([|]|$)');
  end if;
end;
$$;
grant select (gender), update (gender) on public.nemesam to service_role;
create or replace function public.celestial_directory_v3(p_uids text[])
returns table(id bigint,uid text,name text,nickname text,relationship text,origin text,gender text,tags text,
  "gameId" text,friend_status text,file text,deleted_at timestamptz,
  first_encounter timestamptz,last_encounter timestamptz,encounter_count bigint)
language sql stable security invoker set search_path='' as $$
  select p.id,p.uid,p.name,p.nickname,p.relationship,p.origin,p.gender,p.tags,p."gameId",p.friend_status,p.file,p.deleted_at,
    e.first_encounter,e.last_encounter,coalesce(e.encounter_count,0)
  from public.nemesam p
  left join lateral(select min(x.occurred_at) first_encounter,max(x.occurred_at) last_encounter,count(*) encounter_count
    from public.encounters x where x.player_id=p.id and x.removed_at is null) e on true
  where p_uids is null or p.uid=any(p_uids);
$$;
revoke all on function public.celestial_directory_v3(text[]) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_directory_v3(text[]) to service_role;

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
    from (select * from public.celestial_directory_v3(null) order by id limit 1000 offset p_offset) d;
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


create or replace function public.celestial_workspace_batch(p_uids text[],p_operation text,p_value text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare stars text[]; custom_categories jsonb; target_category jsonb; items jsonb; n integer;
begin
  if p_uids is null or cardinality(p_uids) not between 1 and 1000 or
    cardinality(p_uids)<>(select count(distinct u) from unnest(p_uids) u) or
    exists(select 1 from unnest(p_uids) u where u !~ '^[0-9]{1,32}$') or
    p_operation is null or p_operation not in ('archive','restore','star','unstar','category-add','tag-add','tag-toggle','relationship','relationship-toggle','origin','gender') then
    raise exception 'Invalid batch';
  end if;
  if p_operation in ('category-add','tag-add','tag-toggle','relationship','relationship-toggle','origin') and
     (p_value is null or length(btrim(p_value)) not between 1 and 500 or (p_operation like 'tag-%' and strpos(p_value,'|')>0)) then
    raise exception 'Invalid value';
  end if;
  if (p_operation='gender' and (p_value is null or p_value not in ('M','F','clear'))) or
    (p_operation like 'tag-%' and lower(btrim(p_value)) in ('m','f')) then
    raise exception 'Invalid gender or reserved tag';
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
  elsif p_operation='gender' then
    update public.nemesam set gender=case when p_value='clear' then '' else p_value end where uid=any(p_uids);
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
  select coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb) into items from public.celestial_directory_v3(p_uids) d;
  return jsonb_build_object('players',items,'starred',to_jsonb(stars),'category',target_category);
end;
$$;
revoke all on function public.celestial_workspace_batch(text[],text,text) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_workspace_batch(text[],text,text) to service_role;

commit;
,'','g')) not in ('m','f')),'') as other_tags
  from public.nemesam p
  cross join lateral unnest(string_to_array(coalesce(p.tags,''),'|')) with ordinality as t(value,ord)
  group by p.id
)
update public.nemesam p set
  gender=case
    when (t.male or p.gender='M') and (t.female or p.gender='F') or p.gender='both' then 'both'
    when t.male or p.gender='M' then 'M'
    when t.female or p.gender='F' then 'F'
    else p.gender end,
  tags=t.other_tags
from tokens t where p.id=t.id and (t.male or t.female);
do $$
begin
  if not exists(select 1 from pg_constraint where conrelid='public.nemesam'::regclass and conname='celestial_gender_allowed') then
    alter table public.nemesam add constraint celestial_gender_allowed check (gender in ('','M','F','both'));
  end if;
  if not exists(select 1 from pg_constraint where conrelid='public.nemesam'::regclass and conname='celestial_tags_no_gender') then
    alter table public.nemesam add constraint celestial_tags_no_gender check (coalesce(tags,'') !~* '(^|[|])[[:space:]]*[mf][[:space:]]*([|]|$)');
  end if;
end;
$$;
grant select (gender), update (gender) on public.nemesam to service_role;
create or replace function public.celestial_directory_v3(p_uids text[])
returns table(id bigint,uid text,name text,nickname text,relationship text,origin text,gender text,tags text,
  "gameId" text,friend_status text,file text,deleted_at timestamptz,
  first_encounter timestamptz,last_encounter timestamptz,encounter_count bigint)
language sql stable security invoker set search_path='' as $$
  select p.id,p.uid,p.name,p.nickname,p.relationship,p.origin,p.gender,p.tags,p."gameId",p.friend_status,p.file,p.deleted_at,
    e.first_encounter,e.last_encounter,coalesce(e.encounter_count,0)
  from public.nemesam p
  left join lateral(select min(x.occurred_at) first_encounter,max(x.occurred_at) last_encounter,count(*) encounter_count
    from public.encounters x where x.player_id=p.id and x.removed_at is null) e on true
  where p_uids is null or p.uid=any(p_uids);
$$;
revoke all on function public.celestial_directory_v3(text[]) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_directory_v3(text[]) to service_role;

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
    from (select * from public.celestial_directory_v3(null) order by id limit 1000 offset p_offset) d;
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


create or replace function public.celestial_workspace_batch(p_uids text[],p_operation text,p_value text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare stars text[]; custom_categories jsonb; target_category jsonb; items jsonb; n integer;
begin
  if p_uids is null or cardinality(p_uids) not between 1 and 1000 or
    cardinality(p_uids)<>(select count(distinct u) from unnest(p_uids) u) or
    exists(select 1 from unnest(p_uids) u where u !~ '^[0-9]{1,32}$') or
    p_operation is null or p_operation not in ('archive','restore','star','unstar','category-add','tag-add','tag-toggle','relationship','relationship-toggle','origin','gender') then
    raise exception 'Invalid batch';
  end if;
  if p_operation in ('category-add','tag-add','tag-toggle','relationship','relationship-toggle','origin') and
     (p_value is null or length(btrim(p_value)) not between 1 and 500 or (p_operation like 'tag-%' and strpos(p_value,'|')>0)) then
    raise exception 'Invalid value';
  end if;
  if (p_operation='gender' and (p_value is null or p_value not in ('M','F','clear'))) or
    (p_operation like 'tag-%' and lower(btrim(p_value)) in ('m','f')) then
    raise exception 'Invalid gender or reserved tag';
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
  elsif p_operation='gender' then
    update public.nemesam set gender=case when p_value='clear' then '' else p_value end where uid=any(p_uids);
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
  select coalesce(jsonb_agg(to_jsonb(d)),'[]'::jsonb) into items from public.celestial_directory_v3(p_uids) d;
  return jsonb_build_object('players',items,'starred',to_jsonb(stars),'category',target_category);
end;
$$;
revoke all on function public.celestial_workspace_batch(text[],text,text) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_workspace_batch(text[],text,text) to service_role;

commit;
