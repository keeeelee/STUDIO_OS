ALTER TABLE public.production_items
  DROP CONSTRAINT IF EXISTS production_items_type_check;

ALTER TABLE public.production_items
  ADD CONSTRAINT production_items_type_check
  CHECK (
    item_type IN (
      'image',
      'video',
      'audio',
      'music',
      'other',
      'prop',
      'equipment'
    )
  );