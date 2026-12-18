-- Return only the name and day/month needed by the parish calendar.
create or replace function public.agenda_birthdays()
returns table(person_id uuid, person_name text, birth_day smallint, birth_month smallint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.current_parish() is null or not
    (public.has_app_permission('portal.view') or public.has_app_permission('notices.manage')) then
    raise exception 'No autorizado.' using errcode='42501';
  end if;
  return query
  select p.id, coalesce(nullif(btrim(p.display_name),''),btrim(concat_ws(' ',p.first_name,p.last_name))),
    p.birth_day,p.birth_month
  from public.people p
  where p.parish_id=public.current_parish() and p.active
    and p.birth_day is not null and p.birth_month is not null
  order by p.birth_month,p.birth_day,p.id;
end;
$$;
revoke all on function public.agenda_birthdays() from public,anon;
grant execute on function public.agenda_birthdays() to authenticated;

create or replace function public.schedule_agenda_reminder(
  p_id uuid, p_event_key text, p_event_date date, p_title text, p_message text,
  p_send_date date, p_send_time time, p_audience text, p_people uuid[]
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_parish uuid := public.current_parish();
  v_send timestamptz := (p_send_date + p_send_time) at time zone 'America/Tijuana';
  v_id uuid;
  v_source uuid;
begin
  if v_parish is null or not public.has_app_permission('notices.manage') then
    raise exception 'No autorizado.' using errcode='42501';
  end if;
  if p_event_key is null or length(p_event_key) not between 1 and 100
     or p_event_date is null or p_send_date is null or p_send_time is null
     or p_send_time < time '05:00' or p_send_time >= time '12:00'
     or p_send_date > p_event_date or v_send <= now() then
    raise exception 'Elige una mañana futura, entre las 05:00 y las 11:59, antes del evento o el mismo día.';
  end if;
  if p_event_key !~ '^(mass|activity|event|birthday):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Evento inválido.';
  end if;
  v_source := split_part(p_event_key,':',2)::uuid;
  if (split_part(p_event_key,':',1)='mass' and not exists (
        select 1 from public.masses where id=v_source and parish_id=v_parish and mass_date=p_event_date and status in ('published','finished')))
     or (split_part(p_event_key,':',1)='activity' and not exists (
        select 1 from public.community_activities where id=v_source and parish_id=v_parish and activity_date=p_event_date and status='scheduled'))
     or (split_part(p_event_key,':',1)='birthday' and not exists (
        select 1 from public.people p where p.id=v_source and p.parish_id=v_parish and p.active
          and p.birth_month is not null and p.birth_day is not null
          and p_event_date = make_date(extract(year from p_event_date)::int,p.birth_month,1)
            + (least(p.birth_day::int,extract(day from
                (make_date(extract(year from p_event_date)::int,p.birth_month,1) + interval '1 month - 1 day'))::int)-1)))
     or (split_part(p_event_key,':',1)='event' and not exists (
        select 1 from public.agenda_events where id=v_source and parish_id=v_parish and event_date=p_event_date)) then
    raise exception 'El evento cambió o ya no está disponible. Recarga la agenda.';
  end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 180
     or p_message is null or length(btrim(p_message)) not between 1 and 10000
     or p_audience is null or p_audience not in ('all','selected') then
    raise exception 'Datos de recordatorio inválidos.';
  end if;
  if p_audience='selected' and (coalesce(cardinality(p_people),0)=0 or exists (
    select 1 from unnest(p_people) as x(id)
    left join public.people p on p.id=x.id and p.parish_id=v_parish and p.active
    where p.id is null
  )) then raise exception 'Selecciona servidores activos de la parroquia.'; end if;
  if p_id is null then
    insert into public.agenda_reminders(parish_id,event_key,event_date,title,message,send_at,audience_type,person_ids,created_by)
    values(v_parish,p_event_key,p_event_date,btrim(p_title),btrim(p_message),v_send,p_audience,
      case when p_audience='selected' then p_people else '{}'::uuid[] end,auth.uid())
    returning id into v_id;
  else
    update public.agenda_reminders set event_date=p_event_date,title=btrim(p_title),message=btrim(p_message),
      send_at=v_send,audience_type=p_audience,person_ids=case when p_audience='selected' then p_people else '{}'::uuid[] end
    where id=p_id and parish_id=v_parish and status='scheduled' and event_key=p_event_key
    returning id into v_id;
    if v_id is null then raise exception 'Recordatorio no disponible para editar.'; end if;
  end if;
  return v_id;
exception when unique_violation then
  raise exception 'Este evento ya tiene un recordatorio programado. Edítalo desde la agenda.';
end;
$$;
revoke all on function public.schedule_agenda_reminder(uuid,text,date,text,text,date,time,text,uuid[]) from public,anon;
grant execute on function public.schedule_agenda_reminder(uuid,text,date,text,text,date,time,text,uuid[]) to authenticated;

-- A change to the source invalidates any pending birthday reminder.
create or replace function public.cancel_changed_birthday_reminder()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_changed boolean;
begin
  if tg_op='DELETE' then v_changed := true;
  else
    v_changed := old.birth_day is distinct from new.birth_day
      or old.birth_month is distinct from new.birth_month
      or old.active is distinct from new.active
      or old.parish_id is distinct from new.parish_id
      or old.display_name is distinct from new.display_name
      or old.first_name is distinct from new.first_name
      or old.last_name is distinct from new.last_name;
  end if;
  if v_changed then
    update public.agenda_reminders set status='cancelled'
    where parish_id=old.parish_id and event_key='birthday:' || old.id::text and status='scheduled';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.cancel_changed_birthday_reminder() from public,anon,authenticated;
create trigger agenda_birthday_changed after update or delete on public.people
for each row execute function public.cancel_changed_birthday_reminder();
