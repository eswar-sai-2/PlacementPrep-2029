-- Private Storage for screenshots and image uploads embedded in notes.
-- Files are stored under <auth.uid()>/<note-id>/<random-name> and access is
-- limited to the authenticated owner of the first folder.

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'note-images',
  'note-images',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'image/webp']::text[]
)
on conflict (id) do nothing;

do $$
declare
  bucket_is_public boolean;
begin
  select public into bucket_is_public
  from storage.buckets
  where id = 'note-images';

  if bucket_is_public is distinct from false then
    raise exception 'The note-images bucket must exist and remain private.';
  end if;
end $$;

drop policy if exists note_images_select_own on storage.objects;
create policy note_images_select_own on storage.objects
  for select to authenticated
  using (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists note_images_insert_own on storage.objects;
create policy note_images_insert_own on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists note_images_update_own on storage.objects;
create policy note_images_update_own on storage.objects
  for update to authenticated
  using (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists note_images_delete_own on storage.objects;
create policy note_images_delete_own on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'note-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
