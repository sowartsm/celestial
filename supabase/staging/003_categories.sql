-- Celestial 2.0 STAGING ONLY. Run after 002_workspace.sql.
begin;

do $$
begin
  if to_regclass('public.workspace_members') is null
     or to_regclass('public.encounters') is null
     or to_regclass('public.player_history') is null
     or to_regprocedure('public.celestial_add_player(text,text,text)') is null then
    raise exception 'STOP: this is not a prepared Celestial staging database.';
  end if;
end;
$$;

-- Keep the original categories.custom JSON format and update under the same
-- row lock as starred players. A category delete never deletes a player.
create or replace function public.celestial_category_action(
  p_action text, p_id text, p_label text, p_uid text, p_member boolean
)
returns void language plpgsql set search_path = '' as $$
declare
  items jsonb;
  item jsonb;
  members jsonb;
  idx integer;
  label_text text;
begin
  if p_action is null or p_action not in ('category-create','category-rename','category-delete','category-member')
     or p_id is null or length(btrim(p_id))=0 or length(p_id)>128 then
    raise exception 'Invalid category action' using errcode='22023';
  end if;
  label_text := btrim(p_label);
  if p_action in ('category-create','category-rename') then
    if label_text is null or length(label_text)=0 or length(label_text)>80 then
      raise exception 'Invalid category name' using errcode='22023';
    end if;
  end if;

  insert into public.categories(id) values ('main') on conflict (id) do nothing;
  select coalesce(custom, '[]'::jsonb) into items
    from public.categories where id='main' for update;
  if jsonb_typeof(items) <> 'array' then
    raise exception 'Existing category data is not an array' using errcode='22023';
  end if;

  select (c.ordinality-1)::integer, c.value into idx,item
  from jsonb_array_elements(items) with ordinality as c(value,ordinality)
  where c.value->>'id'=p_id limit 1;

  if p_action in ('category-create','category-rename') and exists(
    select 1 from jsonb_array_elements(items) as c(value)
    where lower(btrim(c.value->>'label'))=lower(label_text)
      and (p_action='category-create' or c.value->>'id'<>p_id)
  ) then
    raise exception 'Duplicate category name' using errcode='23505';
  end if;

  if p_action='category-create' then
    if idx is not null then
      raise exception 'Duplicate category ID' using errcode='23505';
    end if;
    items := items || jsonb_build_array(jsonb_build_object('id',p_id,'label',label_text,'uids','[]'::jsonb));
  else
    if idx is null then
      raise exception 'Category not found' using errcode='P0002';
    end if;
    if p_action='category-rename' then
      items := jsonb_set(items, array[idx::text,'label'], to_jsonb(label_text));
    elsif p_action='category-delete' then
      items := items - idx;
    else
      if p_uid is null or p_uid !~ '^[0-9]{1,32}$' or p_member is null then
        raise exception 'Invalid player membership' using errcode='22023';
      end if;
      if p_member and not exists(select 1 from public.nemesam where uid=p_uid and deleted_at is null) then
        raise exception 'Player not found' using errcode='P0002';
      end if;
      members := coalesce(item->'uids','[]'::jsonb);
      if jsonb_typeof(members)<>'array' then
        raise exception 'Malformed category membership' using errcode='22023';
      end if;
      if p_member and not (members ? p_uid) then
        members := members || jsonb_build_array(p_uid);
      elsif not p_member then
        members := members - p_uid;
      end if;
      items := jsonb_set(items, array[idx::text,'uids'], members);
    end if;
  end if;
  update public.categories set custom=items where id='main';
end;
$$;
revoke all on function public.celestial_category_action(text,text,text,text,boolean) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_category_action(text,text,text,text,boolean) to service_role;
commit;
