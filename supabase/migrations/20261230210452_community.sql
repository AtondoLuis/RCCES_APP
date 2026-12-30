-- A response covers the current set of services for one celebration.
create table public.mass_responses (
 mass_id uuid references public.masses on delete cascade,
 person_id uuid references public.people on delete cascade,
 services uuid[] not null, attending boolean not null,
 responded_at timestamptz not null default now(), primary key(mass_id,person_id)
);
alter table public.mass_responses enable row level security;
alter table public.person_availability add column portal_day boolean not null default false;
create unique index own_day on public.person_availability(person_id,mass_date) where portal_day;

create function public.portal_day(p_date date,p_block boolean) returns void
language plpgsql security definer set search_path='' as $$
declare who uuid;
begin
 select p.person_id into who from public.profiles p join public.people s on s.id=p.person_id and s.active and s.parish_id=p.parish_id
 where p.id=auth.uid() and p.active and public.has_app_permission('portal.view');
 if who is null or p_date is null or p_date < (now() at time zone 'America/Tijuana')::date
 or p_date > (now() at time zone 'America/Tijuana')::date+366 then raise exception 'Fecha o cuenta inválida'; end if;
 if p_block then
 insert into public.person_availability(person_id,mass_date,status,portal_day) values(who,p_date,'unavailable',true) on conflict do nothing;
 else
 delete from public.person_availability where person_id=who and mass_date=p_date and portal_day;
 end if;
end $$;

create view public.community_slots with (security_invoker=true) as
 select mass_id,person_id,service_id from public.mass_assignments where person_id is not null
 union select mass_id,person_id,service_id from public.cleaning_assignments where mass_id is not null and person_id is not null;

create function public.service_responses() returns table(mass_id uuid,person_id uuid,services uuid[],attending boolean,blocked boolean)
language sql stable security definer set search_path='' as $$
 with slots as (
 select m.id, a.person_id,m.mass_date,m.mass_time_id,array_agg(a.service_id order by a.service_id) ids
 from public.masses m join public.community_slots a on a.mass_id=m.id
 join public.people s on s.id=a.person_id and s.parish_id=m.parish_id and s.active
 where m.parish_id=public.current_parish() and m.status='published'
 and m.mass_date >= (now() at time zone 'America/Tijuana')::date
 and (public.can_manage_commissions() or (public.is_current_portal_person(a.person_id) and public.has_app_permission('commissions.view_own')))
 group by m.id,a.person_id)
 select s.id,s.person_id,s.ids,r.attending,exists(select from public.person_availability v
 where v.person_id=s.person_id and v.status='unavailable' and v.mass_date=s.mass_date and (v.mass_time_id is null or v.mass_time_id=s.mass_time_id))
 from slots s left join public.mass_responses r on r.mass_id=s.id and r.person_id=s.person_id and r.services=s.ids;
$$;

create function public.answer_mass(p_mass uuid,p_yes boolean,p_services uuid[],p_day date,p_time uuid) returns void
language plpgsql security definer set search_path='' as $$
declare who uuid;
begin
 perform 1 from public.masses m left join public.mass_times t on t.id=m.mass_time_id
 where m.id=p_mass and m.mass_date=p_day and m.mass_time_id is not distinct from p_time
 and m.mass_date+coalesce(t.time,time '23:59:59')>now() at time zone 'America/Tijuana' for update of m;
 if not found then raise exception 'Horario modificado o pasado'; end if;
 select s.person_id into who from public.service_responses() s where s.mass_id=p_mass
 and public.is_current_portal_person(s.person_id) and s.services=p_services and (not p_yes or not s.blocked);
 if who is null then raise exception 'Revisa tus servicios y disponibilidad'; end if;
 insert into public.mass_responses values(p_mass,who,p_services,p_yes,now())
 on conflict(mass_id,person_id) do update set attending=p_yes,services=p_services,responded_at=now();
end $$;

create table public.mass_log (
 id bigint generated always as identity primary key, parish_id uuid not null, mass_id uuid not null,
 actor text, changed_at timestamptz default now(), detail text not null
);
alter table public.mass_log enable row level security;
create policy "coordinacion" on public.mass_log for select to authenticated using(parish_id=public.current_parish() and public.can_manage_commissions());
grant select on public.mass_log to authenticated;
create function public.track_celebration() returns trigger language plpgsql security definer set search_path='' as $$
declare m public.masses; info text;
begin
 if tg_table_name='masses' then
 m:=coalesce(new,old);
 if tg_op='UPDATE' and (old.mass_date,old.mass_time_id,old.status) is distinct from (new.mass_date,new.mass_time_id,new.status) then
 delete from public.mass_responses where mass_id=m.id;
 end if;
 info:=m.title||' · '||m.mass_date||' · '||m.status;
 else
 select * into m from public.masses where id=coalesce(new.mass_id,old.mass_id);
 if m.id is null then return null; end if;
 info:=(select name from public.services where id=coalesce(new.service_id,old.service_id))||' · '||
 coalesce((select first_name||' '||last_name from public.people where id=coalesce(new.person_id,old.person_id)),'Invitado');
 end if;
 insert into public.mass_log(parish_id,mass_id,actor,detail) values(m.parish_id,m.id,
 (select full_name from public.profiles where id=auth.uid()),tg_op||' · '||coalesce(info,'Servicio'));
 return null;
end $$;
create trigger mass_log after insert or update or delete on public.masses for each row execute function public.track_celebration();
create trigger service_log after insert or update or delete on public.mass_assignments for each row execute function public.track_celebration();
create trigger cleaning_log after insert or update or delete on public.cleaning_assignments for each row execute function public.track_celebration();

create function public.notice_audience(p_notice uuid) returns table(person text,seen timestamptz)
language sql stable security definer set search_path='' as $$
 select coalesce(nullif(pe.display_name,''),pr.full_name,'Servidor'),r.read_at
 from public.announcements a join public.profiles pr on pr.parish_id=a.parish_id and pr.active
 join public.people pe on pe.id=pr.person_id and pe.active and pe.parish_id=a.parish_id
 left join public.announcement_reads r on r.profile_id=pr.id and r.announcement_id=a.id
 where a.id=p_notice and a.parish_id=public.current_parish() and public.has_app_permission('notices.manage')
 and a.status='published' and a.published_at<=now()
 and (a.audience_type='all' or (a.audience_type='class' and pe.class_id=a.audience_class_id)
 or (a.audience_type='selected' and exists(select from public.announcement_recipients ar where ar.announcement_id=a.id and ar.person_id=pe.id)))
 order by r.read_at nulls first;
$$;

create table public.prayers(
 id uuid primary key default gen_random_uuid(), parish_id uuid default public.current_parish() references public.parishes on delete cascade,
 author uuid default auth.uid() references public.profiles on delete cascade, body text not null check(length(trim(body)) between 1 and 300),
 shared boolean not null default false, created_at timestamptz default now() not null
);
alter table public.prayers enable row level security;
create policy "intentions" on public.prayers for select to authenticated using(parish_id=public.current_parish() and public.has_app_permission('portal.view') and (author=auth.uid() or shared));
create policy "create prayer" on public.prayers for insert to authenticated with check(parish_id=public.current_parish() and author=auth.uid() and public.has_app_permission('portal.view'));
create policy "remove prayer" on public.prayers for delete to authenticated using(parish_id=public.current_parish() and (author=auth.uid() or (shared and public.has_app_permission('notices.manage'))));
grant select,delete,insert on public.prayers to authenticated;
revoke all on function public.track_celebration(), public.answer_mass(uuid,boolean,uuid[],date,uuid),public.portal_day(date,boolean),public.service_responses(),public.notice_audience(uuid) from public,anon;
grant execute on function public.answer_mass(uuid,boolean,uuid[],date,uuid),public.portal_day(date,boolean),public.service_responses(),public.notice_audience(uuid) to authenticated;
create or replace function public.is_current_person_assigned_to_mass(p_mass_id uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.community_slots a where a.mass_id=p_mass_id and public.is_current_portal_person(a.person_id));
$$;
create policy "own published cleaning" on public.cleaning_assignments for select to authenticated using (
 public.has_app_permission('commissions.view_own') and public.is_current_portal_person(person_id)
 and exists(select from public.masses m where m.id=mass_id and m.status='published' and m.parish_id=public.current_parish()));

create function public.period_report(p_kind text,p_first date,p_last date)
returns table(day date, person text, subject text, result text, amount numeric)
language sql stable security invoker set search_path='' as $$
 select m.mass_date,concat_ws(' ',p.first_name,p.last_name),m.title,s.name,null::numeric
 from public.community_slots a join public.masses m on m.id=a.mass_id join public.services s on s.id=a.service_id
 join public.people p on p.id=a.person_id and p.parish_id=m.parish_id
 where p_kind='Servicios' and public.can_manage_commissions() and m.status='finished'
 and m.mass_date between p_first and p_last and m.parish_id=public.current_parish()
 union all
 select c.activity_date,concat_ws(' ',p.first_name,p.last_name),c.name,
 case when r.status='present' then 'Presente' when r.is_justified then 'Justificada' when r.status='absent' then 'Falta' else 'Pendiente' end,null::numeric
 from public.attendance_records r join public.community_activities c on c.id=r.activity_id join public.people p on p.id=r.server_id and p.parish_id=c.parish_id
 where p_kind='Asistencias' and public.has_app_permission('attendance.view_all') and c.activity_date between p_first and p_last and c.parish_id=public.current_parish()
 union all
 select f.paid_at,concat_ws(' ',p.first_name,p.last_name),e.name,'Pagado',f.amount
 from public.fundraising_payments f join public.fundraising_events e on e.id=f.event_id join public.people p on p.id=f.server_id and p.parish_id=e.parish_id
 where p_kind='Aportaciones' and public.has_app_permission('treasury.export') and public.has_app_permission('treasury.view')
 and f.status='active' and f.paid_at between p_first and p_last and e.parish_id=public.current_parish()
 order by 1,2,3,4,5;
$$;
grant select on public.community_slots to authenticated;
revoke all on function public.period_report(text,date,date) from public,anon;
grant execute on function public.period_report(text,date,date) to authenticated;
create function public.coordination_totals() returns table(attendance numeric,unread bigint)
language sql stable security invoker set search_path='' as $$
 with d as (select (now() at time zone 'America/Tijuana')::date as today)
 select
 case when public.has_app_permission('attendance.view_all') then (
 select round(100*avg(case when r.status='present' then 1 else 0 end))
 from public.attendance_records r join public.community_activities c on c.id=r.activity_id cross join d
 where c.parish_id=public.current_parish() and c.activity_date between date_trunc('month',today)::date and today
 and (r.status='present' or (r.status='absent' and not r.is_justified))) end,
 case when public.has_app_permission('notices.manage') then (
 select count(*) from public.announcements a cross join lateral public.notice_audience(a.id) n
 where a.parish_id=public.current_parish() and a.status='published' and a.published_at<=now()
 and (a.expires_at is null or a.expires_at>=now()) and n.seen is null) end
 where public.can_manage_commissions();
$$;
revoke all on function public.coordination_totals() from public,anon;
grant execute on function public.coordination_totals() to authenticated;
