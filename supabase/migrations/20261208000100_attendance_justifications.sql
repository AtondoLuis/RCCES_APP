alter table public.attendance_records
  add column if not exists is_justified boolean not null default false,
  add column if not exists justification text;

create or replace function public.toggle_attendance(p_activity_id uuid,p_server_id uuid,p_present boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare v_activity public.community_activities%rowtype;
begin
  if not public.can_manage_attendance() then raise exception 'No autorizado.'; end if;
  select * into v_activity from public.community_activities
  where id=p_activity_id and parish_id=public.current_parish() for update;
  if not found then raise exception 'Actividad no encontrada.'; end if;
  if not exists (
    select 1 from public.activity_participants ap
    where ap.activity_id=p_activity_id and ap.server_id=p_server_id
  ) then raise exception 'El servidor no está convocado a esta actividad.'; end if;
  insert into public.attendance_records(activity_id,server_id,status,marked_by,marked_at)
  values (p_activity_id,p_server_id,case when p_present then 'present' else 'absent' end,auth.uid(),now())
  on conflict(activity_id,server_id) do update set
    status=excluded.status,
    is_justified=case when excluded.status='present' then false else attendance_records.is_justified end,
    justification=case when excluded.status='present' then null else attendance_records.justification end,
    marked_by=excluded.marked_by,marked_at=excluded.marked_at,updated_at=now();
  return case when p_present then 'present' else 'absent' end;
end $$;
revoke all on function public.toggle_attendance(uuid,uuid,boolean) from public, anon;
grant execute on function public.toggle_attendance(uuid,uuid,boolean) to authenticated;

create or replace function public.set_attendance_justification(
  p_activity_id uuid,
  p_server_id uuid,
  p_is_justified boolean,
  p_justification text
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.can_manage_attendance() then raise exception 'No autorizado.'; end if;
  if length(coalesce(p_justification,'')) > 2000 then raise exception 'La justificación no puede exceder 2000 caracteres.'; end if;
  if not exists (
    select 1 from public.community_activities
    where id=p_activity_id and parish_id=public.current_parish()
  ) then raise exception 'Actividad no encontrada.'; end if;
  update public.attendance_records
  set is_justified=p_is_justified,
      justification=case when p_is_justified then nullif(btrim(p_justification),'') else null end,
      updated_at=now()
  where activity_id=p_activity_id and server_id=p_server_id and status='absent';
  if not found then raise exception 'Solo se puede justificar una inasistencia registrada.'; end if;
end $$;
revoke all on function public.set_attendance_justification(uuid,uuid,boolean,text) from public, anon;
grant execute on function public.set_attendance_justification(uuid,uuid,boolean,text) to authenticated;
