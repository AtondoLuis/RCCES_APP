-- Calendar metadata only; commission assignments remain protected by their RLS.
create or replace function public.agenda_masses(p_start date, p_end date)
returns table(id uuid, mass_date date, mass_time_id uuid, title text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.current_parish() is null or not
    (public.has_app_permission('portal.view') or public.has_app_permission('notices.manage')) then
    raise exception 'No autorizado.' using errcode='42501';
  end if;
  if p_start is null or p_end is null or p_end <= p_start or p_end - p_start > 62 then
    raise exception 'Rango de fechas inválido.';
  end if;
  return query
  select m.id,m.mass_date,m.mass_time_id,m.title
  from public.masses m
  where m.parish_id=public.current_parish() and m.status in ('published','finished')
    and m.mass_date >= p_start and m.mass_date < p_end
  order by m.mass_date,m.id;
end;
$$;
revoke all on function public.agenda_masses(date,date) from public,anon;
grant execute on function public.agenda_masses(date,date) to authenticated;
