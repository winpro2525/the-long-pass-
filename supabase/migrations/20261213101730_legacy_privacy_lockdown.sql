begin;

-- Keep historical rows, but remove API access for retired education features.
revoke all on table
  public.admin_messages,
  public.announcements,
  public.chat_messages,
  public.comments,
  public.exams,
  public.levels,
  public.notifications,
  public.points_events,
  public.post_likes,
  public.posts,
  public.profiles,
  public.results,
  public.site_settings,
  public.student_posts,
  public.submissions,
  public.weekly_awards
from public, anon, authenticated;

do $$
declare p record;
begin
  for p in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = any (array[
        'admin_messages','announcements','chat_messages','comments','exams','levels',
        'notifications','points_events','post_likes','posts','profiles','results',
        'site_settings','student_posts','submissions','weekly_awards'
      ])
  loop
    execute format('drop policy %I on %I.%I', p.policyname, p.schemaname, p.tablename);
  end loop;
end;
$$;

-- Make legacy media inaccessible without authentication; retain every stored object.
update storage.buckets set public = false where id in ('student-media', 'gaming-media');
drop policy if exists smedia_select_all on storage.objects;
drop policy if exists smedia_insert_own on storage.objects;
drop policy if exists smedia_update_own on storage.objects;
drop policy if exists smedia_delete_rules on storage.objects;
drop policy if exists media_select_all on storage.objects;
drop policy if exists media_insert_admin on storage.objects;
drop policy if exists media_delete_admin on storage.objects;

-- Retired RPCs no longer need public execution; creator RPCs and is_admin are untouched.
revoke execute on function public.award_share(bigint) from public, anon, authenticated;
revoke execute on function public.claim_daily_visit() from public, anon, authenticated;
revoke execute on function public.increment_downloads(bigint) from public, anon, authenticated;

commit;
