-- FEAT-121 (#999, #1081, #468): sources that complete a wine's description
-- (Vivino, a pasted link). One data step, then the schema, in one implicit
-- transaction (no BEGIN/COMMIT: design.md, « Migration qui transforme des
-- données »).

-- #1081: the curve origin shown in a wine's drawer ("réglage manuel" /
-- "référence de cave") was read from `lockedFields`, which goes below. It is
-- now read from the provenance of `curveShape` (`fieldSources`). A curve that
-- was set and never touched by hand (its origin read "référence de cave"
-- before this update) keeps that origin; a curve touched by hand has no
-- provenance (manual), as before.
-- A `fieldSources` that is not an object (never written so, but the column
-- is free JSON) is read as no provenance at all, as by the API.
UPDATE "products"
SET "fieldSources" = (CASE WHEN jsonb_typeof("fieldSources") = 'object' THEN "fieldSources" ELSE '{}'::jsonb END)
  || '{"curveShape": "maturity_reference"}'::jsonb
WHERE "curveShape" IS NOT NULL
  AND NOT ('curveShape' = ANY ("lockedFields"))
  AND NOT COALESCE(jsonb_typeof("fieldSources") = 'object' AND "fieldSources" ? 'curveShape', false);

-- Invariant: every curve set and not locked now carries a provenance.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "products"
    WHERE "curveShape" IS NOT NULL
      AND NOT ('curveShape' = ANY ("lockedFields"))
      AND NOT COALESCE(jsonb_typeof("fieldSources") = 'object' AND "fieldSources" ? 'curveShape', false)
  ) THEN
    RAISE EXCEPTION 'FEAT-121: a curve set from a maturity reference was left without its provenance';
  END IF;
END $$;

-- #1081: the manual-entry lock is gone: the review screen of a source is the
-- only way a value read elsewhere reaches a wine, field by field.
ALTER TABLE "products" DROP COLUMN "lockedFields";
ALTER TABLE "bottles" DROP COLUMN "lockedFields";

-- #468: the Vivino and Whiskybase keys, neither read nor written since, and
-- the configuration history rows that cite them (before #760 a row per field,
-- then a row of the "integrations" section, which held only these two keys).
ALTER TABLE "SystemConfig" DROP COLUMN "vivinoKeyEnc";
ALTER TABLE "SystemConfig" DROP COLUMN "whiskybaseKeyEnc";
DELETE FROM "config_change_logs" WHERE "fieldName" IN ('vivinoKeyEnc', 'whiskybaseKeyEnc', 'integrations');

-- One switch per source, off on every instance until its admin turns it on.
ALTER TABLE "SystemConfig" ADD COLUMN "enrichmentVivinoEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SystemConfig" ADD COLUMN "enrichmentLinkEnabled" BOOLEAN NOT NULL DEFAULT false;

-- Read on a source, kept apart from the member's data: never part of the
-- cellar's value nor of the spending.
ALTER TABLE "products" ADD COLUMN "vivinoRating" DOUBLE PRECISION;
ALTER TABLE "products" ADD COLUMN "vivinoRatingCount" INTEGER;
ALTER TABLE "products" ADD COLUMN "vivinoRatingReadAt" TIMESTAMP(3);
ALTER TABLE "products" ADD COLUMN "seenPrice" DECIMAL(12,2);
ALTER TABLE "products" ADD COLUMN "seenPriceCurrency" TEXT;
ALTER TABLE "products" ADD COLUMN "seenPriceReadAt" TIMESTAMP(3);
ALTER TABLE "products" ADD COLUMN "vivinoTaste" JSONB;
ALTER TABLE "products" ADD COLUMN "vivinoTasteReadAt" TIMESTAMP(3);
