create extension if not exists pg_cron with schema pg_catalog;

create table public.agenda_events (
  id uuid primary key default gen_random_uuid(),
  parish_id uuid not null references public.parishes(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 180),
  description text not null default '' check (length(description) <= 10000),
  event_date date not null,
  event_time time,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index agenda_events_parish_date_idx on public.agenda_events(parish_id,event_date);
alter table public.agenda_events enable row level security;
create policy "agenda read" on public.agenda_events for select to authenticated
using (parish_id=public.current_parish() and (public.has_app_permission('portal.view') or public.has_app_permission('notices.manage')));
create policy "agenda manage" on public.agenda_events for all to authenticated
using (parish_id=public.current_parish() and public.has_app_permission('notices.manage'))
with check (parish_id=public.current_parish() and public.has_app_permission('notices.manage'));

create table public.agenda_reminders (
  id uuid primary key default gen_random_uuid(),
  parish_id uuid not null references public.parishes(id) on delete cascade,
  event_key text not null,
  event_date date not null,
  title text not null check (length(btrim(title)) between 1 and 180),
  message text not null check (length(btrim(message)) between 1 and 10000),
  send_at timestamptz not null,
  audience_type text not null check (audience_type in ('all','selected')),
  person_ids uuid[] not null default '{}',
  status text not null default 'scheduled' check (status in ('scheduled','sent','cancelled')),
  announcement_id uuid references public.announcements(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index agenda_reminders_one_scheduled_idx on public.agenda_reminders(parish_id,event_key) where status='scheduled';
create index agenda_reminders_due_idx on public.agenda_reminders(send_at) where status='scheduled';
alter table public.agenda_reminders enable row level security;
create policy "agenda reminders managers read" on public.agenda_reminders for select to authenticated
using (parish_id=public.current_parish() and public.has_app_permission('notices.manage'));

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
  if p_event_key !~ '^(mass|activity|event):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception 'Evento inválido.';
  end if;
  v_source := split_part(p_event_key,':',2)::uuid;
  if (split_part(p_event_key,':',1)='mass' and not exists (
        select 1 from public.masses where id=v_source and parish_id=v_parish and mass_date=p_event_date and status in ('published','finished')))
     or (split_part(p_event_key,':',1)='activity' and not exists (
        select 1 from public.community_activities where id=v_source and parish_id=v_parish and activity_date=p_event_date and status='scheduled'))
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

create or replace function public.cancel_agenda_reminder(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.has_app_permission('notices.manage') then raise exception 'No autorizado.' using errcode='42501'; end if;
  update public.agenda_reminders set status='cancelled'
  where id=p_id and parish_id=public.current_parish() and status='scheduled';
  if not found then raise exception 'Recordatorio no disponible.'; end if;
end;
$$;
revoke all on function public.cancel_agenda_reminder(uuid) from public,anon;
grant execute on function public.cancel_agenda_reminder(uuid) to authenticated;

-- Called by pg_cron. Row locks and the status change keep delivery atomic.
create or replace function public.dispatch_due_agenda_reminders()
returns void language plpgsql security definer set search_path = '' as $$
declare r public.agenda_reminders%rowtype; v_notice uuid;
begin
  for r in select * from public.agenda_reminders
    where status='scheduled' and send_at<=now() order by send_at for update skip locked
  loop
    if r.event_date < (now() at time zone 'America/Tijuana')::date then
      update public.agenda_reminders set status='cancelled' where id=r.id;
      continue;
    end if;
    if r.audience_type='selected' and not exists (
      select 1 from public.people p where p.id=any(r.person_ids) and p.parish_id=r.parish_id and p.active
    ) then
      update public.agenda_reminders set status='cancelled' where id=r.id;
      continue;
    end if;
    insert into public.announcements(parish_id,title,description,published_at,expires_at,priority,
      audience_type,status,created_by,updated_by)
    values(r.parish_id,r.title,r.message,now(),
      ((r.event_date+1)::timestamp at time zone 'America/Tijuana'),'normal',
      r.audience_type,'published',r.created_by,r.created_by)
    returning id into v_notice;
    if r.audience_type='selected' then
      insert into public.announcement_recipients(announcement_id,person_id)
      select v_notice,p.id from public.people p
      where p.id=any(r.person_ids) and p.parish_id=r.parish_id and p.active;
    end if;
    update public.agenda_reminders set status='sent',announcement_id=v_notice where id=r.id;
  end loop;
end;
$$;
revoke all on function public.dispatch_due_agenda_reminders() from public,anon,authenticated;
select cron.schedule('rcces-agenda-reminders','*/5 * * * *','select public.dispatch_due_agenda_reminders()');

-- Cancel pending reminders when their source is moved or removed so stale dates are never sent.
create or replace function public.cancel_changed_agenda_source()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_key text; v_changed boolean;
begin
  if tg_table_name='masses' then
    v_key := 'mass:' || old.id::text;
    if tg_op='DELETE' then v_changed := true;
    else v_changed := old.mass_date is distinct from new.mass_date
      or old.mass_time_id is distinct from new.mass_time_id
      or old.status is distinct from new.status or old.title is distinct from new.title; end if;
  elsif tg_table_name='community_activities' then
    v_key := 'activity:' || old.id::text;
    if tg_op='DELETE' then v_changed := true;
    else v_changed := old.activity_date is distinct from new.activity_date
      or old.start_time is distinct from new.start_time or old.status is distinct from new.status
      or old.name is distinct from new.name; end if;
  else
    v_key := 'event:' || old.id::text;
    if tg_op='DELETE' then v_changed := true;
    else v_changed := old.event_date is distinct from new.event_date
      or old.event_time is distinct from new.event_time or old.title is distinct from new.title; end if;
  end if;
  if v_changed then
    update public.agenda_reminders set status='cancelled'
    where parish_id=old.parish_id and event_key=v_key and status='scheduled';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.cancel_changed_agenda_source() from public,anon,authenticated;
create trigger agenda_mass_changed after update or delete on public.masses
for each row execute function public.cancel_changed_agenda_source();
create trigger agenda_activity_changed after update or delete on public.community_activities
for each row execute function public.cancel_changed_agenda_source();
create trigger agenda_event_changed after update or delete on public.agenda_events
for each row execute function public.cancel_changed_agenda_source();
