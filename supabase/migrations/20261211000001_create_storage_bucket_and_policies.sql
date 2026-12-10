-- =========================================================
-- STUDIO OS: Private Storage Bucket and Access Policies
-- Date: 2026-12-11
-- =========================================================

-- 1. Create private storage bucket
INSERT INTO storage.buckets (
  id,
  name,
  public
)
VALUES (
  'studio-assets',
  'studio-assets',
  false
);

-- 2. Allow users to read their own files
CREATE POLICY "studio_assets_select_own_folder"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'studio-assets'
  AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
);

-- 3. Allow users to upload to their own folder
CREATE POLICY "studio_assets_insert_own_folder"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'studio-assets'
  AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
);

-- 4. Allow users to update files within their own folder
CREATE POLICY "studio_assets_update_own_folder"
ON storage.objects
FOR UPDATE
TO authenticated
USING (
  bucket_id = 'studio-assets'
  AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
)
WITH CHECK (
  bucket_id = 'studio-assets'
  AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
);

-- 5. Allow users to delete files in their own folder
CREATE POLICY "studio_assets_delete_own_folder"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'studio-assets'
  AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
);
