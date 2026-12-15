-- Count each service once per completed commission and server, including linked cleaning.
create or replace function public.server_service_history(p_all boolean default false)
returns table(person_id uuid, person_name text, service_id uuid, service_name text, times_served bigint)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_parish uuid;
  v_person uuid;
  v_role text;
begin
  select p.parish_id, p.person_id, p.role::text into v_parish, v_person, v_role
  from public.profiles p where p.id = auth.uid() and p.active = true;
  if v_parish is null then raise exception 'Perfil no autorizado.' using errcode = '42501'; end if;
  if p_all then
    if v_role <> 'ADMIN' then raise exception 'Reporte reservado para administración.' using errcode = '42501'; end if;
  elsif v_person is null or not public.has_app_permission('portal.view') then
    raise exception 'No hay un servidor vinculado autorizado.' using errcode = '42501';
  end if;

  return query
  with completed as (
    select m.id from public.masses m
    where m.parish_id = v_parish and m.status = 'finished'
  ), assignments as (
    select a.mass_id, a.person_id, a.service_id
    from public.mass_assignments a join completed m on m.id = a.mass_id
    union
    select a.mass_id, a.person_id, a.service_id
    from public.cleaning_assignments a join completed m on m.id = a.mass_id
    where a.parish_id = v_parish and a.service_id is not null
  )
  select p.id, coalesce(nullif(p.display_name, ''), btrim(p.first_name || ' ' || p.last_name)),
         s.id, s.name, count(*)
  from assignments a
  join public.people p on p.id = a.person_id and p.parish_id = v_parish
  join public.services s on s.id = a.service_id
  where p_all or p.id = v_person
  group by p.id, p.display_name, p.first_name, p.last_name, s.id, s.name
  order by 2, 4, 1, 3;
end;
$$;
revoke all on function public.server_service_history(boolean) from public, anon;
grant execute on function public.server_service_history(boolean) to authenticated;
