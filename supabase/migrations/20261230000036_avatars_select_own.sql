-- Profile photos: an account can see the files in its own avatars folder (admins: any), so it can
-- also delete them. Storage finds an object through SELECT before deleting it; without this policy
-- removing the previous photo after a change (setMyAvatar in src/lib/avatar.ts, the app's
-- avatar_repository) found nothing and left the old file behind.
-- The bucket stays public: anyone can still open a photo by its URL; this only adds listing and
-- deleting through the API for the owner. Requires 20261127000035. Safe to re-run.

DROP POLICY IF EXISTS "Avatars: read own folder or (admin) any" ON storage.objects;
CREATE POLICY "Avatars: read own folder or (admin) any" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'avatars' AND ((storage.foldername(name))[1] = auth.uid()::text OR public.is_admin()));
