-- Celestial 2.0 STAGING ONLY. Run after 005_fast_reads.sql.
begin;
do $$
begin
  if to_regclass('public.workspace_members') is null
     or to_regclass('public.encounters') is null
     or to_regclass('public.player_history') is null
     or to_regprocedure('public.celestial_admin_directory(uuid,integer)') is null then
    raise exception 'STOP: this is not a prepared Celestial staging database.';
  end if;
end;
$$;

-- Keep original row identity separately, since staging already has its own IDs.
alter table public.nemesam add column if not exists legacy_id bigint;
create unique index if not exists nemesam_legacy_id_unique on public.nemesam(legacy_id) where legacy_id is not null;

-- Preserve the previous staging categories when test players are archived.
create table if not exists public.celestial_import_receipts (
  id text primary key,
  imported_at timestamptz not null default now(),
  player_count integer not null,
  encounter_count integer not null,
  archived_uids text[] not null,
  previous_categories jsonb
);
alter table public.celestial_import_receipts enable row level security;
revoke all on public.celestial_import_receipts from PUBLIC, anon, authenticated, service_role;
grant select, insert on public.celestial_import_receipts to service_role;

create or replace function public.celestial_legacy_import_preview()
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object(
    'active_uids',coalesce((select jsonb_agg(uid order by uid) from public.nemesam where deleted_at is null),'[]'::jsonb),
    'existing_import_count',(select count(*) from public.nemesam where legacy_id is not null),
    'receipt',(select to_jsonb(r) - 'previous_categories' from public.celestial_import_receipts r where id='legacy-765-v1')
  );
$$;
revoke all on function public.celestial_legacy_import_preview() from PUBLIC, anon, authenticated;
grant execute on function public.celestial_legacy_import_preview() to service_role;

-- All player rows, archived test rows, encounters, categories and the receipt
-- either commit in the same request or roll back together on any error.
create or replace function public.celestial_import_legacy(
  p_players jsonb,p_category jsonb,p_archive_uids text[]
)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  current_uids text[];
  expected_uids text[];
  previous_categories jsonb;
  imported_count integer;
  encounter_count integer;
  expected_encounters integer;
begin
  if jsonb_typeof(p_players) is distinct from 'array'
     or jsonb_array_length(p_players)<>765
     or p_category->>'id' is distinct from 'main'
     or not (p_category ? 'starred' and p_category ? 'custom')
     or jsonb_typeof(p_category->'starred') not in ('array','null')
     or jsonb_typeof(p_category->'custom') not in ('array','null')
     or p_archive_uids is null then
    raise exception 'Invalid backup shape or count';
  end if;
  lock table public.nemesam, public.categories in share row exclusive mode;
  if exists(select 1 from public.celestial_import_receipts where id='legacy-765-v1')
     or exists(select 1 from public.nemesam where legacy_id is not null) then
    raise exception 'Legacy import already exists; verify receipt rather than retrying';
  end if;
  select coalesce(array_agg(uid order by uid),'{}'::text[]) into current_uids
    from public.nemesam where deleted_at is null;
  select coalesce(array_agg(u order by u),'{}'::text[]) into expected_uids from unnest(p_archive_uids) u;
  if current_uids is distinct from expected_uids then
    raise exception 'Staging players changed; preview again';
  end if;
  if exists(select 1 from jsonb_array_elements(p_players) item
    where jsonb_typeof(item->'original') is distinct from 'object'
       or coalesce(item->'original'->>'uid','') !~ '^[0-9]{1,32}$'
       or coalesce(item->'original'->>'id','') !~ '^[1-9][0-9]*$'
       or not (item ? 'occurred_at')) then
    raise exception 'Invalid player payload';
  end if;
  if exists(select 1 from jsonb_array_elements(p_players) item
      join public.nemesam n on n.uid=item->'original'->>'uid') then
    raise exception 'Existing staging UID conflicts with the backup; import stopped';
  end if;

  select to_jsonb(c) into previous_categories from public.categories c where c.id='main';
  update public.nemesam set deleted_at=now() where deleted_at is null and uid=any(expected_uids);
  insert into public.nemesam(
    legacy_id,created_at,uid,name,nickname,note,"friendNote","privateNote",file,relationship,origin,"gameId",tags,dob,friend_status)
  select (j->>'id')::bigint,(j->>'created_at')::timestamptz,j->>'uid',j->>'name',j->>'nickname',
    j->>'note',j->>'friendNote',j->>'privateNote',j->>'file',j->>'relationship',j->>'origin',j->>'gameId',j->>'tags',
    (j->>'dob')::date,j->>'friend_status'
  from (select item->'original' as j from jsonb_array_elements(p_players) item) records;
  get diagnostics imported_count=row_count;
  if imported_count<>765 then raise exception 'Unexpected inserted player count'; end if;

  select count(*) into expected_encounters from jsonb_array_elements(p_players) item where item->>'occurred_at' is not null;
  insert into public.encounters(player_id,occurred_at,source)
  select n.id,(item->>'occurred_at')::timestamptz,'legacy-file'
    from jsonb_array_elements(p_players) item
    join public.nemesam n on n.legacy_id=(item->'original'->>'id')::bigint
    where item->>'occurred_at' is not null;
  get diagnostics encounter_count=row_count;
  if encounter_count<>expected_encounters then raise exception 'Unexpected inserted encounter count'; end if;

  insert into public.categories(id,starred,custom)
  values ('main',
    case when jsonb_typeof(p_category->'starred')='null' then null
      else array(select jsonb_array_elements_text(p_category->'starred')) end,
    case when jsonb_typeof(p_category->'custom')='null' then null else p_category->'custom' end)
  on conflict(id) do update set starred=excluded.starred,custom=excluded.custom;

  insert into public.celestial_import_receipts(id,player_count,encounter_count,archived_uids,previous_categories)
    values('legacy-765-v1',imported_count,encounter_count,expected_uids,previous_categories);
  return jsonb_build_object('players',imported_count,'encounters',encounter_count,'archived_test_players',cardinality(expected_uids));
end;
$$;
revoke all on function public.celestial_import_legacy(jsonb,jsonb,text[]) from PUBLIC, anon, authenticated;
grant execute on function public.celestial_import_legacy(jsonb,jsonb,text[]) to service_role;
commit;
