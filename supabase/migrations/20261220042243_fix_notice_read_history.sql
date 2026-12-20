-- A recipient may read their published notices after expiration as well.
create or replace function public.is_announcement_recipient_with_history(p_announcement_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.has_app_permission('notices.view') and exists (
    select 1
    from public.announcements a
    join public.profiles pr on pr.id=auth.uid() and pr.active and pr.parish_id=a.parish_id
    left join public.people pe on pe.id=pr.person_id and pe.parish_id=pr.parish_id
    where a.id=p_announcement_id and a.status='published'
      and a.published_at is not null and a.published_at<=now()
      and (
        a.audience_type='all'
        or (a.audience_type='class' and pe.class_id=a.audience_class_id)
        or (a.audience_type='selected' and exists (
          select 1 from public.announcement_recipients ar
          where ar.announcement_id=a.id and ar.person_id=pr.person_id
        ))
      )
  );
$$;
revoke all on function public.is_announcement_recipient_with_history(uuid) from public,anon;
grant execute on function public.is_announcement_recipient_with_history(uuid) to authenticated,service_role;

drop policy "announcements recipient select" on public.announcements;
create policy "announcements recipient select" on public.announcements
for select to authenticated using (public.is_announcement_recipient_with_history(id));

drop policy "announcement reads own insert" on public.announcement_reads;
create policy "announcement reads own insert" on public.announcement_reads
for insert to authenticated with check (
  profile_id=auth.uid() and public.is_announcement_recipient_with_history(announcement_id)
);
drop policy "announcement reads own update" on public.announcement_reads;
create policy "announcement reads own update" on public.announcement_reads
for update to authenticated using (
  profile_id=auth.uid() and public.is_announcement_recipient_with_history(announcement_id)
) with check (
  profile_id=auth.uid() and public.is_announcement_recipient_with_history(announcement_id)
);

-- The personal portal must show only addressed notices, even for notice managers.
create or replace function public.portal_announcements()
returns table(id uuid, title text, description text, published_at timestamptz,
  expires_at timestamptz, priority text, activity_id uuid, read_at timestamptz)
language sql stable security invoker set search_path = ''
as $$
  select a.id,a.title,a.description,a.published_at,a.expires_at,a.priority,a.activity_id,r.read_at
  from public.announcements a
  left join public.announcement_reads r on r.announcement_id=a.id and r.profile_id=auth.uid()
  where public.is_announcement_recipient_with_history(a.id)
  order by a.published_at desc;
$$;
revoke all on function public.portal_announcements() from public,anon;
grant execute on function public.portal_announcements() to authenticated;
