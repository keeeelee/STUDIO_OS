-- PostgreSQL 15+. Removing a media asset only clears the portrait link.
ALTER TABLE public.characters
  ADD COLUMN IF NOT EXISTS reference_asset_id uuid,
  ADD CONSTRAINT characters_reference_owner_fk
    FOREIGN KEY (user_id, reference_asset_id)
    REFERENCES public.media_assets (user_id, id)
    ON DELETE SET NULL (reference_asset_id);
