create table public.portal_devices(
 endpoint text primary key check(length(endpoint)<2048),
 owner_id uuid not null default auth.uid() references public.profiles on delete cascade,
 keys jsonb not null check(octet_length(keys::text)<512),
 delivered date
);
alter table public.portal_devices enable row level security;
revoke all on public.portal_devices from public,anon,authenticated;
grant select,insert,delete on public.portal_devices to authenticated;
grant all on public.portal_devices to service_role;
create policy "personal devices" on public.portal_devices for all to authenticated
 using(owner_id=auth.uid()) with check(owner_id=auth.uid() and public.has_app_permission('portal.view'));
create function public.daily_portal_devices() returns table(endpoint text,keys jsonb)
language sql security definer set search_path='' as $$
 with local_day as (select (now() at time zone 'America/Tijuana')::date today)
 select d.endpoint,d.keys from public.portal_devices d
 join public.profiles pr on pr.id=d.owner_id and pr.active
 left join public.people pe on pe.id=pr.person_id and pe.parish_id=pr.parish_id
 cross join local_day
 where d.delivered is distinct from today and not exists(select from public.profile_permission_overrides o where o.profile_id=pr.id and o.permission_key='portal.view' and not o.allowed)
 and (
 exists(select from public.community_slots s join public.masses m on m.id=s.mass_id
 where s.person_id=pr.person_id and m.parish_id=pr.parish_id and m.status='published'
 and (m.mass_date= today+1 or (m.mass_date>=today and exists(select from public.mass_log l where l.mass_id=m.id and l.changed_at>=now()-interval '25 hours'))))
 or exists(select from public.activity_participants a join public.community_activities c on c.id=a.activity_id
 where a.server_id=pr.person_id and c.parish_id=pr.parish_id and c.status='scheduled' and c.activity_date between today and today+1)
 or exists(select from public.people p where p.parish_id=pr.parish_id and p.active and p.birth_month=extract(month from today) and p.birth_day=extract(day from today))
 or exists(select from public.announcements a where a.parish_id=pr.parish_id and a.status='published' and a.published_at<=now()
 and (a.expires_at is null or a.expires_at>now()) and (a.priority in ('urgent','high') or a.published_at>=now()-interval '25 hours')
 and (a.audience_type='all' or (a.audience_type='class' and pe.class_id=a.audience_class_id) or (a.audience_type='selected' and exists(select from public.announcement_recipients ar where ar.announcement_id=a.id and ar.person_id=pr.person_id)))
 and not exists(select from public.announcement_reads r where r.profile_id=pr.id and r.announcement_id=a.id))
 ) order by d.endpoint limit 200;
$$;
revoke all on function public.daily_portal_devices() from public,anon,authenticated;
grant execute on function public.daily_portal_devices() to service_role;
