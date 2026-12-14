begin;

create table if not exists public.creator_attachments (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.creator_items(id) on delete cascade,
  storage_path text not null unique,
  original_name text not null check (char_length(original_name) between 1 and 255),
  mime_type text not null default 'application/octet-stream' check (char_length(mime_type) <= 255),
  byte_size bigint not null check (byte_size >= 0 and byte_size <= 52428800),
  created_at timestamptz not null default now()
);

create index if not exists creator_attachments_item_created_idx
  on public.creator_attachments (item_id, created_at, id);

alter table public.creator_attachments enable row level security;
revoke all on table public.creator_attachments from anon, authenticated;
grant select (id, item_id, original_name, mime_type, byte_size, created_at)
  on table public.creator_attachments to anon, authenticated;
grant insert, update, delete on table public.creator_attachments to authenticated;
grant select on table public.creator_attachments to authenticated;

drop policy if exists creator_attachments_read_published on public.creator_attachments;
create policy creator_attachments_read_published
  on public.creator_attachments for select to anon, authenticated
  using (
    public.is_admin()
    or exists (
      select 1 from public.creator_items i
      where i.id = creator_attachments.item_id and i.is_published
    )
  );

drop policy if exists creator_attachments_manage_admin on public.creator_attachments;
create policy creator_attachments_manage_admin
  on public.creator_attachments for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('creator-attachments', 'creator-attachments', false, 52428800, null)
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = null;

drop policy if exists creator_attachments_storage_admin_insert on storage.objects;
create policy creator_attachments_storage_admin_insert
  on storage.objects for insert to authenticated
  with check (bucket_id = 'creator-attachments' and public.is_admin());

drop policy if exists creator_attachments_storage_admin_select on storage.objects;
create policy creator_attachments_storage_admin_select
  on storage.objects for select to authenticated
  using (bucket_id = 'creator-attachments' and public.is_admin());

drop policy if exists creator_attachments_storage_admin_update on storage.objects;
create policy creator_attachments_storage_admin_update
  on storage.objects for update to authenticated
  using (bucket_id = 'creator-attachments' and public.is_admin())
  with check (bucket_id = 'creator-attachments' and public.is_admin());

drop policy if exists creator_attachments_storage_admin_delete on storage.objects;
create policy creator_attachments_storage_admin_delete
  on storage.objects for delete to authenticated
  using (bucket_id = 'creator-attachments' and public.is_admin());

commit;
