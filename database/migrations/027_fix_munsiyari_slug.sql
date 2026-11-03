-- Migration 027: Safe Remediation for Munsiyari Destination Slug (YAT-BUG-01)
-- Restores the canonical slug 'munsiyari' for destination id 'e108c204-5ee9-466d-92e4-3f7e8fa2660a'
-- Verifies slug uniqueness before updating.

BEGIN;

DO $$
BEGIN
  -- Verify target destination exists
  IF NOT EXISTS (
    SELECT 1 FROM destinations WHERE id = 'e108c204-5ee9-466d-92e4-3f7e8fa2660a'
  ) THEN
    RAISE EXCEPTION 'Target destination e108c204-5ee9-466d-92e4-3f7e8fa2660a not found';
  END IF;

  -- Verify slug 'munsiyari' is not already taken by another destination
  IF EXISTS (
    SELECT 1 FROM destinations 
    WHERE slug = 'munsiyari' 
      AND id <> 'e108c204-5ee9-466d-92e4-3f7e8fa2660a'
  ) THEN
    RAISE EXCEPTION 'Slug munsiyari is already in use by another destination';
  END IF;

  -- Perform safe update
  UPDATE destinations
  SET slug = 'munsiyari',
      updated_at = NOW()
  WHERE id = 'e108c204-5ee9-466d-92e4-3f7e8fa2660a'
    AND slug <> 'munsiyari';

  RAISE NOTICE 'Destination e108c204-5ee9-466d-92e4-3f7e8fa2660a slug successfully updated to munsiyari';
END $$;

COMMIT;
