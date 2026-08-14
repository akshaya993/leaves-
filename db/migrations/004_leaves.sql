-- db/migrations/004_leaves.sql
-- Feature 06 (Leaves). The ONLY DDL in this feature.
-- Run once:
--   psql -U school_app -d school -f db/migrations/004_leaves.sql
-- Safe to re-run: every statement is guarded.
--
-- WHY THIS FILE EXISTS
--   The frozen v1.1 schema stores ONE leave bucket (total_annual_leaves,
--   used_leaves) in whole days only, and leave_requests cannot express a
--   half day, a bucket choice, or a cancellation. Feature 06 needs:
--     1. two buckets per staff member: casual (reset yearly by admin) and
--        earned (carries forward across years) -> 4 numeric columns,
--        one decimal place, because half-day leaves produce 10.5 balances
--     2. half-day requests (0.5 days, first or second half)
--     3. a 'cancelled' status (history is kept, days are refunded)
--     4. the bucket a request drew from (leave_type) so refunds return
--        to the right bucket
--     5. staff_details rows for bus + admin accounts (they apply too)
--   db/schema.sql is the frozen v1.1 baseline and is NOT touched by this file.
--   `git diff db/schema.sql` must come back empty at the end of feature 06.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. staff_details: two buckets
-- ---------------------------------------------------------------------------
-- casual  -> reset to 0 when the admin runs the year reset
-- earned  -> never touched by the reset; the remaining balance carries forward
-- Defaults 12 + 8 = 20 leave days per year for every future staff row.
ALTER TABLE staff_details
  ADD COLUMN IF NOT EXISTS casual_total NUMERIC(5,1) NOT NULL DEFAULT 12,
  ADD COLUMN IF NOT EXISTS casual_used  NUMERIC(5,1) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS earned_total NUMERIC(5,1) NOT NULL DEFAULT 8,
  ADD COLUMN IF NOT EXISTS earned_used  NUMERIC(5,1) NOT NULL DEFAULT 0;

-- Carry the old single-bucket values into the casual bucket. Guarded so a
-- second run (where the old columns are already gone) is harmless.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_name = 'staff_details' AND column_name = 'total_annual_leaves'
  ) THEN
    UPDATE staff_details
       SET casual_total = total_annual_leaves,
           casual_used  = used_leaves;
  END IF;
END $$;

-- The old columns are dropped only after their data has been copied. One
-- value must never be stored in two places.
ALTER TABLE staff_details DROP COLUMN IF EXISTS total_annual_leaves;
ALTER TABLE staff_details DROP COLUMN IF EXISTS used_leaves;

-- ---------------------------------------------------------------------------
-- 2. Leave accounts for bus + admin logins
-- ---------------------------------------------------------------------------
-- Only the 20 teachers had staff_details rows. Bus drivers and the admin
-- apply for leave too, so they get rows with the standard defaults (12 + 8).
-- employee_id stays NULL for them - feature 11 owns employee records.
INSERT INTO staff_details (profile_id)
SELECT p.id
  FROM profiles p
 WHERE p.role IN ('admin','bus')
   AND NOT EXISTS (
     SELECT 1 FROM staff_details sd WHERE sd.profile_id = p.id
   );

-- ---------------------------------------------------------------------------
-- 3. leave_requests: bucket, half-day marker, decimal days
-- ---------------------------------------------------------------------------
-- leave_type records which bucket paid for the request, so a reject/cancel
-- refunds the SAME bucket. DEFAULT 'casual' backfills the seeded requests.
ALTER TABLE leave_requests
  ADD COLUMN IF NOT EXISTS leave_type TEXT NOT NULL DEFAULT 'casual'
    CHECK (leave_type IN ('casual','earned')),
  ADD COLUMN IF NOT EXISTS half_day TEXT
    CHECK (half_day IN ('first','second'));

-- Half days make fractional totals possible (0.5, 1.5, ...).
ALTER TABLE leave_requests
  ALTER COLUMN total_days TYPE NUMERIC(4,1);

-- A half day is one calendar day worth exactly 0.5. Full requests carry no
-- marker. Enforced declaratively so bad data cannot be written by anyone.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'leave_requests_half_day_shape'
  ) THEN
    ALTER TABLE leave_requests
      ADD CONSTRAINT leave_requests_half_day_shape
      CHECK (half_day IS NULL OR (start_date = end_date AND total_days = 0.5));
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. 'cancelled' joins the status list
-- ---------------------------------------------------------------------------
-- A cancelled request keeps its row (history stays visible) and its days are
-- refunded. Re-adding the constraint re-validates existing rows, which the
-- seeded rows pass.
ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS leave_requests_status_check;
ALTER TABLE leave_requests
  ADD CONSTRAINT leave_requests_status_check
  CHECK (status IN ('pending','approved','rejected','cancelled'));

COMMIT;
