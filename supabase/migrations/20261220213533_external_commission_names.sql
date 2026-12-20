-- Guest names belong to a commission, never to the parish's people directory.
create table public.mass_external_assignments (
  id uuid primary key default gen_random_uuid(),
  mass_id uuid not null references public.masses(id) on delete cascade,
  service_id uuid not null references public.services(id) on delete restrict,
  display_order integer not null check (display_order >= 0),
  external_name text not null check (length(btrim(external_name)) between 1 and 120),
  unique (mass_id, service_id, display_order)
);
alter table public.mass_external_assignments enable row level security;
revoke all on public.mass_external_assignments from public,anon;
grant select,insert,update,delete on public.mass_external_assignments to authenticated,service_role;

create policy "external assignments read visible commissions" on public.mass_external_assignments
for select to authenticated using (exists (
  select 1 from public.masses m where m.id=mass_id and m.parish_id=public.current_parish()
));
create policy "external assignments edit commissions" on public.mass_external_assignments
for all to authenticated using (public.can_manage_commissions() and exists (
  select 1 from public.masses m where m.id=mass_id and m.parish_id=public.current_parish()
    and (public.is_staff() or m.status <> 'finished')
)) with check (public.can_manage_commissions() and exists (
  select 1 from public.masses m where m.id=mass_id and m.parish_id=public.current_parish()
    and (public.is_staff() or m.status <> 'finished')
));

-- Keep a slot unique across directory and guest assignments, including older clients.
create or replace function public.guard_commission_external_slot()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_table_name='mass_external_assignments' then
    if exists (select 1 from public.mass_assignments a where a.mass_id=new.mass_id
        and a.service_id=new.service_id and a.display_order=new.display_order)
       or exists (select 1 from public.cleaning_assignments a where a.mass_id=new.mass_id
        and a.service_id=new.service_id and a.display_order=new.display_order) then
      raise exception 'El lugar ya tiene un servidor asignado.';
    end if;
  elsif new.mass_id is not null and new.service_id is not null and exists (
    select 1 from public.mass_external_assignments a where a.mass_id=new.mass_id
      and a.service_id=new.service_id and a.display_order=new.display_order
  ) then
    raise exception 'Este lugar tiene un nombre externo. Actualiza la aplicación para editarlo.';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_commission_external_slot() from public,anon;
create trigger guard_external_assignment_slot before insert or update on public.mass_external_assignments
for each row execute function public.guard_commission_external_slot();
create trigger guard_mass_assignment_slot before insert or update on public.mass_assignments
for each row execute function public.guard_commission_external_slot();
create trigger guard_cleaning_assignment_slot before insert or update on public.cleaning_assignments
for each row execute function public.guard_commission_external_slot();

-- Save both kinds of assignments in one transaction using the existing commission save.
create or replace function public.save_mass_with_external_assignments(
  p_mass_id uuid, p_parish_id uuid, p_mass_date date, p_mass_time_id uuid,
  p_title text, p_subtitle text, p_liturgical_cycle text, p_status public.mass_status,
  p_liturgical_text_title text, p_liturgical_text text, p_liturgical_text_reference text,
  p_image_url text, p_notes text, p_assignments jsonb, p_preview_visibility jsonb
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  v_mass uuid;
  v_people jsonb;
begin
  if jsonb_typeof(p_assignments) is distinct from 'array' then
    raise exception 'Asignaciones inválidas.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_assignments) x
    where x ? 'external_name' and (
      nullif(btrim(x->>'external_name'),'') is null
      or length(btrim(x->>'external_name')) > 120
      or nullif(x->>'person_id','') is not null
    )
  ) then raise exception 'Nombre externo inválido.'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_assignments) x
    group by x->>'service_id', coalesce(x->>'display_order','0') having count(*) > 1
  ) then raise exception 'Hay dos asignaciones para el mismo lugar.'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_assignments) x
    join public.services s on s.id=(x->>'service_id')::uuid
    where x ? 'external_name' and coalesce(s.stable_key,s.slug,'')='bienvenida'
  ) then raise exception 'Bienvenida no admite asignaciones individuales.'; end if;

  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_people
  from jsonb_array_elements(p_assignments) x where not (x ? 'external_name');
  if p_mass_id is not null then
    -- Serialize edits and remove guest slots before the existing save inserts people.
    perform 1 from public.masses where id=p_mass_id and parish_id=p_parish_id for update;
    delete from public.mass_external_assignments where mass_id=p_mass_id;
  end if;
  v_mass := public.save_mass_with_preview(
    p_mass_id,p_parish_id,p_mass_date,p_mass_time_id,p_title,p_subtitle,p_liturgical_cycle,
    p_status,p_liturgical_text_title,p_liturgical_text,p_liturgical_text_reference,
    p_image_url,p_notes,v_people,p_preview_visibility
  );
  insert into public.mass_external_assignments(mass_id,service_id,display_order,external_name)
  select v_mass,(x->>'service_id')::uuid,coalesce((x->>'display_order')::int,0),btrim(x->>'external_name')
  from jsonb_array_elements(p_assignments) x where x ? 'external_name';
  return v_mass;
end;
$$;
revoke all on function public.save_mass_with_external_assignments(uuid,uuid,date,uuid,text,text,text,public.mass_status,text,text,text,text,text,jsonb,jsonb) from public,anon;
grant execute on function public.save_mass_with_external_assignments(uuid,uuid,date,uuid,text,text,text,public.mass_status,text,text,text,text,text,jsonb,jsonb) to authenticated,service_role;
