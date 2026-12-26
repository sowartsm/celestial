-- Celestial 2.0 STAGING ONLY. Run after 013_separate_gender.sql.
begin;
do $$
begin
  if to_regprocedure('public.celestial_directory_v3(text[])') is null
    or to_regprocedure('public.celestial_friend_profile(uuid,text)') is null
    or to_regclass('public.celestial_import_receipts') is null then
    raise exception 'STOP: not a prepared Celestial staging database';
  end if;
end;
$$;
-- The friend search returns matching active UIDs only. It does not fetch note bodies
-- or consult admin-only information. Membership is checked on every page.
create or replace function public.celestial_search_friend_notes(p_user_id uuid,p_query text,p_offset integer)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare matches jsonb;
begin
  if not exists(select 1 from public.workspace_members where user_id=p_user_id and role='friend') then
    return jsonb_build_object('allowed',false);
  end if;
  if p_query is null or length(btrim(p_query)) not between 1 and 300 or p_offset is null or p_offset<0 then
    raise exception 'Invalid search' using errcode='22023';
  end if;
  select coalesce(jsonb_agg(q.uid order by q.uid),'[]'::jsonb) into matches
    from (
      select p.uid from public.nemesam p
      where p.deleted_at is null and
        (strpos(lower(coalesce(p.note,'')),lower(btrim(p_query)))>0
          or strpos(lower(coalesce(p."friendNote",'')),lower(btrim(p_query)))>0)
      order by p.uid limit 500 offset p_offset
    ) q;
  return jsonb_build_object('allowed',true,'uids',matches);
end;
$$;
revoke all on function public.celestial_search_friend_notes(uuid,text,integer) from PUBLIC,anon,authenticated;
grant execute on function public.celestial_search_friend_notes(uuid,text,integer) to service_role;
notify pgrst, 'reload schema';
commit;
