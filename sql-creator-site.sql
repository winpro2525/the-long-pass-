-- مخطط إضافي لموقع صانع المحتوى؛ لا يحذف أو يغيّر الجداول القديمة.
begin;

create table if not exists public.creator_items (
    id uuid primary key default gen_random_uuid(),
    slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    kind text not null check (kind in ('work', 'note')),
    title text not null check (length(btrim(title)) between 1 and 140),
    summary text not null default '' check (length(summary) <= 280),
    body text not null default '',
    media_path text,
    external_url text,
    is_featured boolean not null default false,
    is_published boolean not null default false,
    sort_order integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists creator_items_public_idx
    on public.creator_items (is_published, is_featured desc, sort_order, created_at desc);

create table if not exists public.creator_profile (
    id smallint primary key check (id = 1),
    display_name text not null default 'ذا لونغ باس' check (length(display_name) between 1 and 80),
    tagline text not null default 'مساحة للأعمال والأفكار الإبداعية' check (length(tagline) <= 140),
    bio text not null default 'أشارك هنا تجاربي ومشاريعي الإبداعية.' check (length(bio) <= 2000),
    avatar_path text,
    contact_email text,
    social_links jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
);

insert into public.creator_profile (id) values (1) on conflict (id) do nothing;

create table if not exists public.creator_comments (
    id uuid primary key default gen_random_uuid(),
    item_id uuid not null references public.creator_items(id) on delete cascade,
    visitor_key uuid not null,
    author_name text check (author_name is null or length(btrim(author_name)) between 1 and 50),
    body text not null check (length(btrim(body)) between 1 and 1000),
    created_at timestamptz not null default now()
);

create index if not exists creator_comments_item_idx
    on public.creator_comments (item_id, created_at desc);
create index if not exists creator_comments_visitor_idx
    on public.creator_comments (visitor_key, created_at desc);

create table if not exists public.creator_likes (
    item_id uuid not null references public.creator_items(id) on delete cascade,
    visitor_key uuid not null,
    created_at timestamptz not null default now(),
    primary key (item_id, visitor_key)
);

alter table public.creator_items enable row level security;
alter table public.creator_profile enable row level security;
alter table public.creator_comments enable row level security;
alter table public.creator_likes enable row level security;

drop policy if exists creator_items_read_public on public.creator_items;
drop policy if exists creator_items_manage_admin on public.creator_items;
create policy creator_items_read_public on public.creator_items
    for select to anon, authenticated using (is_published or public.is_admin());
create policy creator_items_manage_admin on public.creator_items
    for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists creator_profile_read_all on public.creator_profile;
drop policy if exists creator_profile_manage_admin on public.creator_profile;
create policy creator_profile_read_all on public.creator_profile
    for select to anon, authenticated using (true);
create policy creator_profile_manage_admin on public.creator_profile
    for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists creator_comments_read_public on public.creator_comments;
drop policy if exists creator_comments_add_guest on public.creator_comments;
drop policy if exists creator_comments_delete_admin on public.creator_comments;
create policy creator_comments_read_public on public.creator_comments
    for select to anon, authenticated using (
        exists (select 1 from public.creator_items i where i.id = item_id and i.is_published)
        or public.is_admin()
    );
create policy creator_comments_delete_admin on public.creator_comments
    for delete to authenticated using (public.is_admin());

drop policy if exists creator_likes_add_guest on public.creator_likes;
drop policy if exists creator_likes_remove_guest on public.creator_likes;
create policy creator_likes_add_guest on public.creator_likes
    for insert to anon, authenticated with check (
        visitor_key is not null
        and exists (select 1 from public.creator_items i where i.id = item_id and i.is_published)
    );
create policy creator_likes_remove_guest on public.creator_likes
    for delete to anon, authenticated using (true);

revoke all on public.creator_items, public.creator_profile from anon, authenticated;
grant select on public.creator_items, public.creator_profile to anon, authenticated;
grant insert, update, delete on public.creator_items, public.creator_profile to authenticated;
revoke all on public.creator_comments from anon, authenticated;
revoke all (id, item_id, visitor_key, author_name, body, created_at) on public.creator_comments from anon, authenticated;
grant select (id, item_id, author_name, body, created_at) on public.creator_comments to anon, authenticated;
grant insert (item_id, visitor_key, author_name, body) on public.creator_comments to anon, authenticated;
grant delete on public.creator_comments to authenticated;
revoke all on public.creator_likes from anon, authenticated;
revoke all (item_id, visitor_key, created_at) on public.creator_likes from anon, authenticated;

create or replace function public.creator_like_counts()
returns table (item_id uuid, likes_count bigint)
language sql stable security definer
set search_path = public
as $$
    select l.item_id, count(*)::bigint
    from public.creator_likes l
    join public.creator_items i on i.id = l.item_id
    where i.is_published
    group by l.item_id;
$$;

create or replace function public.creator_toggle_like(p_item_id uuid, p_visitor_key uuid)
returns table (liked boolean, likes_count bigint)
language plpgsql security definer
set search_path = public
as $$
declare
    v_liked boolean;
begin
    if p_visitor_key is null or not exists (
        select 1 from public.creator_items where id = p_item_id and is_published
    ) then
        raise exception 'عنصر أو معرّف زائر غير صالح';
    end if;

    delete from public.creator_likes
    where item_id = p_item_id and visitor_key = p_visitor_key;
    if found then
        v_liked := false;
    else
        insert into public.creator_likes (item_id, visitor_key)
        values (p_item_id, p_visitor_key)
        on conflict do nothing;
        v_liked := true;
    end if;

    return query
    select v_liked, count(*)::bigint
    from public.creator_likes
    where item_id = p_item_id;
end;
$$;

revoke all on function public.creator_like_counts() from public;
revoke all on function public.creator_toggle_like(uuid, uuid) from public;
grant execute on function public.creator_like_counts() to anon, authenticated;
grant execute on function public.creator_toggle_like(uuid, uuid) to anon, authenticated;

create or replace function public.limit_creator_comment_rate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    perform pg_advisory_xact_lock(hashtextextended(new.visitor_key::text, 0));
    if exists (
        select 1 from public.creator_comments c
        where c.visitor_key = new.visitor_key
          and c.created_at > now() - interval '15 seconds'
    ) then
        raise exception 'rate_limited';
    end if;
    return new;
end;
$$;

drop trigger if exists creator_comments_rate_limit on public.creator_comments;
create trigger creator_comments_rate_limit
    before insert on public.creator_comments
    for each row execute function public.limit_creator_comment_rate();

create table if not exists public.creator_comment_ip_limits (
    ip_hash text primary key check (ip_hash ~ '^[0-9a-f]{64}$'),
    last_comment_at timestamptz not null
);
create index if not exists creator_comment_ip_limits_last_idx on public.creator_comment_ip_limits (last_comment_at);
alter table public.creator_comment_ip_limits enable row level security;
revoke all on public.creator_comment_ip_limits from public, anon, authenticated;

drop policy if exists creator_comments_add_guest on public.creator_comments;
revoke insert on public.creator_comments from public, anon, authenticated;
revoke insert (item_id, visitor_key, author_name, body) on public.creator_comments from public, anon, authenticated;

drop function if exists public.creator_submit_comment(uuid, uuid, text, text, text);
create function public.creator_submit_comment(p_item_id uuid, p_visitor_key uuid, p_author_name text, p_body text, p_ip_hash text)
returns table (id uuid, item_id uuid, author_name text, body text, created_at timestamptz)
language plpgsql security definer
set search_path = public
as $$
declare
    v_name text := nullif(btrim(p_author_name), '');
    v_body text := btrim(p_body);
    v_last timestamptz;
begin
    if p_visitor_key is null or p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$'
       or length(v_body) not between 1 and 1000
       or (v_name is not null and length(v_name) > 50)
       or not exists (select 1 from public.creator_items where creator_items.id = p_item_id and is_published) then
        raise exception 'تعذر التحقق من بيانات التعليق';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 1));
    delete from public.creator_comment_ip_limits where last_comment_at < now() - interval '2 days';
    select limits.last_comment_at into v_last
    from public.creator_comment_ip_limits limits
    where limits.ip_hash = p_ip_hash for update;
    if found and v_last > now() - interval '15 seconds' then
        raise exception 'rate_limited';
    end if;
    insert into public.creator_comment_ip_limits (ip_hash, last_comment_at)
    values (p_ip_hash, now())
    on conflict (ip_hash) do update set last_comment_at = excluded.last_comment_at;

    return query insert into public.creator_comments as c (item_id, visitor_key, author_name, body)
    values (p_item_id, p_visitor_key, v_name, v_body)
    returning c.id, c.item_id, c.author_name, c.body, c.created_at;
end;
$$;
revoke all on function public.creator_submit_comment(uuid, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.creator_submit_comment(uuid, uuid, text, text, text) to service_role;

insert into storage.buckets (id, name, public)
values ('creator-media', 'creator-media', true)
on conflict (id) do nothing;
update storage.buckets
set file_size_limit = 20971520,
    allowed_mime_types = array['image/jpeg','image/png','image/webp','image/avif','video/mp4','video/webm']
where id = 'creator-media';

drop policy if exists creator_media_read_public on storage.objects;
drop policy if exists creator_media_insert_admin on storage.objects;
drop policy if exists creator_media_update_admin on storage.objects;
drop policy if exists creator_media_delete_admin on storage.objects;
create policy creator_media_read_public on storage.objects
    for select to anon, authenticated using (bucket_id = 'creator-media');
create policy creator_media_insert_admin on storage.objects
    for insert to authenticated with check (bucket_id = 'creator-media' and public.is_admin());
create policy creator_media_update_admin on storage.objects
    for update to authenticated using (bucket_id = 'creator-media' and public.is_admin())
    with check (bucket_id = 'creator-media' and public.is_admin());
create policy creator_media_delete_admin on storage.objects
    for delete to authenticated using (bucket_id = 'creator-media' and public.is_admin());

commit;
