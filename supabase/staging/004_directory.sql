-- Celestial 2.0 STAGING ONLY. Run after 003_categories.sql.
begin;
do $$
begin
  if to_regclass('public.workspace_members') is null
     or to_regclass('public.encounters') is null
     or to_regclass('public.player_history') is null
     or to_regprocedure('public.celestial_category_action(text,text,text,text,boolean)') is null then
    raise exception 'STOP: this is not a prepared Celestial staging database.';
  end if;
end;
$$;

-- One lightweight directory query. No notes, histories, or individual encounter rows.
create or replace function public.celestial_directory()
returns table (
  id bigint, uid text, name text, nickname text, relationship text, origin text,
  tags text, "gameId" text, friend_status text, file text,
  first_encounter timestamptz, last_encounter timestamptz, encounter_count bigint
)
language sql stable set search_path='' as $$
  select p.id,p.uid,p.name,p.nickname,p.relationship,p.origin,p.tags,p."gameId",p.friend_status,p.file,
    e.first_encounter,e.last_encounter,coalesce(e.encounter_count,0)
  from public.nemesam p
  left join (
    select player_id,min(occurred_at) as first_encounter,max(occurred_at) as last_encounter,count(*) as encounter_count
    from public.encounters group by player_id
  ) e on e.player_id=p.id
  where p.deleted_at is null;
$$;
revoke all on function public.celestial_directory() from PUBLIC, anon, authenticated;
grant execute on function public.celestial_directory() to service_role;

-- Preserve search by public note without downloading every note at startup.
create or replace function public.celestial_search_notes(p_query text)
returns table(uid text) language sql stable set search_path='' as $$
  select p.uid from public.nemesam p
  where p.deleted_at is null
    and length(p_query) between 1 and 300
    and strpos(lower(coalesce(p.note,'')),lower(p_query))>0;
$$;
revoke all on function public.celestial_search_notes(text) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_search_notes(text) to service_role;
commit;
