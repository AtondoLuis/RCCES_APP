-- Update existing commissions by ID when moving their date or time.
create or replace function public.save_mass_with_assignments(
  p_mass_id uuid,
  p_parish_id uuid,
  p_mass_date date,
  p_mass_time_id uuid,
  p_title text,
  p_subtitle text,
  p_liturgical_cycle text,
  p_status public.mass_status,
  p_liturgical_text_title text,
  p_liturgical_text text,
  p_liturgical_text_reference text,
  p_image_url text,
  p_notes text,
  p_assignments jsonb
) returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_saved_id uuid;
begin
  if not public.can_manage_commissions() then
    raise exception 'No autorizado';
  end if;

  if p_parish_id is distinct from public.current_parish() then
    raise exception 'Parroquia no autorizada';
  end if;

  begin
    if p_mass_id is null then
      insert into public.masses (
        parish_id, mass_date, mass_time_id, title, subtitle, liturgical_cycle,
        status, liturgical_text_title, liturgical_text, liturgical_text_reference,
        image_url, notes, created_by, updated_at
      ) values (
        p_parish_id, p_mass_date, p_mass_time_id, p_title, p_subtitle, p_liturgical_cycle,
        p_status, p_liturgical_text_title, p_liturgical_text, p_liturgical_text_reference,
        p_image_url, p_notes, auth.uid(), now()
      ) returning id into v_saved_id;
    else
      update public.masses as m set
        mass_date = p_mass_date, mass_time_id = p_mass_time_id,
        title = p_title, subtitle = p_subtitle, liturgical_cycle = p_liturgical_cycle,
        status = p_status, liturgical_text_title = p_liturgical_text_title,
        liturgical_text = p_liturgical_text, liturgical_text_reference = p_liturgical_text_reference,
        image_url = p_image_url, notes = p_notes, updated_at = now()
      where m.id = p_mass_id and m.parish_id = p_parish_id
      returning m.id into v_saved_id;
      if v_saved_id is null then
        raise exception 'Comisión no encontrada o sin permiso para editarla.';
      end if;
    end if;
  exception when unique_violation then
    raise exception 'Ya existe una comisión para esa fecha y horario. Elige otro horario o fecha.';
  end;

  delete from public.mass_assignments as ma
  where ma.mass_id = v_saved_id;

  insert into public.mass_assignments as ma (mass_id, service_id, person_id, display_order)
  select
    v_saved_id,
    (item.value ->> 'service_id')::uuid,
    (item.value ->> 'person_id')::uuid,
    coalesce((item.value ->> 'display_order')::int, 0)
  from jsonb_array_elements(p_assignments) as item(value)
  join public.services s on s.id = (item.value ->> 'service_id')::uuid
  where coalesce(s.stable_key, s.slug, '') <> 'bienvenida'
    and coalesce(s.stable_key, s.slug, '') not like 'limpieza%';

  -- Replace only this commission's cleaning as part of its explicit save.
  delete from public.cleaning_assignments where mass_id = v_saved_id;
  insert into public.cleaning_assignments (parish_id, cleaning_date, gender_group, person_id, mass_id, service_id, display_order)
  select p_parish_id, p_mass_date, coalesce(s.stable_key, s.slug),
    (item.value ->> 'person_id')::uuid, v_saved_id, s.id,
    coalesce((item.value ->> 'display_order')::int, 0)
  from jsonb_array_elements(p_assignments) as item(value)
  join public.services s on s.id = (item.value ->> 'service_id')::uuid
  where coalesce(s.stable_key, s.slug, '') like 'limpieza%';

  return v_saved_id;
end;

$$;
