-- Celestial 2.0 STAGING ONLY. Apply after 014_friend_note_search.sql.
begin;
do $$
begin
  if to_regprocedure('public.celestial_search_friend_notes(uuid,text,integer)') is null
     or to_regclass('public.celestial_import_receipts') is null then
    raise exception 'STOP: not a prepared Celestial staging database';
  end if;
end;
$$;

-- Original Celestial stores pipe-delimited tags. Move only whole gender
-- tokens, never partial words, and retain the spelling and order of other tags.
-- Existing manually chosen gender values take precedence.
with tokens as (
  select p.id,
    bool_or(t.value ~* '^[[:space:]]*(m|male)[[:space:]]*$') as male,
    bool_or(t.value ~* '^[[:space:]]*(f|female)[[:space:]]*$') as female,
    coalesce(string_agg(t.value,'|' order by t.ord) filter
      (where t.value !~* '^[[:space:]]*(m|f|male|female)[[:space:]]*$'),'') as other_tags
  from public.nemesam p
  cross join lateral unnest(string_to_array(coalesce(p.tags,''),'|')) with ordinality as t(value,ord)
  group by p.id
)
update public.nemesam p set
  gender=case
    when p.gender<>'' then p.gender
    when t.male and t.female then 'both'
    when t.male then 'M'
    when t.female then 'F'
    else p.gender end,
  tags=t.other_tags
from tokens t where p.id=t.id and (t.male or t.female);

-- Protect against reintroducing old gender labels as regular tags.
alter table public.nemesam drop constraint if exists celestial_tags_no_gender;
alter table public.nemesam add constraint celestial_tags_no_gender
  check (coalesce(tags,'') !~* '(^|[|])[[:space:]]*(m|f|male|female)[[:space:]]*([|]|$)');
notify pgrst, 'reload schema';
commit;

-- Read-only verification, displayed immediately in the SQL editor.
select count(*) as total_players,
  count(*) filter(where gender='M') as male,
  count(*) filter(where gender='F') as female,
  count(*) filter(where gender='') as unspecified,
  count(*) filter(where gender='both') as needs_review,
  count(*) filter(where coalesce(tags,'') ~* '(^|[|])[[:space:]]*(m|f|male|female)[[:space:]]*([|]|$)') as remaining_gender_tags
from public.nemesam where deleted_at is null;
