create table public.notice_push_requests (
 id uuid primary key default gen_random_uuid(),
 notice_id uuid not null references public.announcements(id) on delete cascade,
 requested_by uuid not null references public.profiles(id),
 requested_at timestamptz not null default now(),
 sent integer not null default 0,
 failed integer not null default 0,
 finished_at timestamptz
);
alter table public.notice_push_requests enable row level security;
revoke all on public.notice_push_requests from public,anon,authenticated;
grant select,update on public.notice_push_requests to service_role;

create function public.claim_notice_push(p_notice uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare req uuid;
begin
 if not public.has_app_permission('notices.manage') or not exists(
 select from public.announcements a where a.id=p_notice and a.parish_id=public.current_parish()
 and a.status='published' and a.published_at<=now() and (a.expires_at is null or a.expires_at>now())
 ) then raise exception 'Aviso no disponible o sin permiso' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_notice::text,0));
 if exists(select from public.notice_push_requests where notice_id=p_notice and requested_at>now()-interval '5 minutes')
 then raise exception 'Espera cinco minutos antes de reenviar'; end if;
 insert into public.notice_push_requests(notice_id,requested_by) values(p_notice,auth.uid()) returning id into req;
 return req;
end $$;
revoke all on function public.claim_notice_push(uuid) from public,anon;
grant execute on function public.claim_notice_push(uuid) to authenticated;

create function public.notice_push_targets(p_request uuid)
returns table(endpoint text,keys jsonb)
language sql stable security definer set search_path='' as $$
 select d.endpoint,d.keys from public.notice_push_requests q
 join public.announcements a on a.id=q.notice_id
 join public.profiles pr on pr.parish_id=a.parish_id and pr.active
 join public.people p on p.id=pr.person_id and p.parish_id=a.parish_id and p.active
 join public.portal_devices d on d.owner_id=pr.id
 where q.id=p_request and a.status='published' and a.published_at<=now()
 and (a.expires_at is null or a.expires_at>now())
 and not exists(select from public.profile_permission_overrides o where o.profile_id=pr.id and o.permission_key='portal.view' and not o.allowed)
 and not exists(select from public.announcement_reads r where r.profile_id=pr.id and r.announcement_id=a.id)
 and (a.audience_type='all' or (a.audience_type='class' and p.class_id=a.audience_class_id)
 or (a.audience_type='selected' and exists(select from public.announcement_recipients ar where ar.announcement_id=a.id and ar.person_id=p.id)))
 order by d.endpoint;
$$;
revoke all on function public.notice_push_targets(uuid) from public,anon,authenticated;
grant execute on function public.notice_push_targets(uuid) to service_role;
