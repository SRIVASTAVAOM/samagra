-- =====================================================================
-- 062: Old receipt number (Fees > Upload Fees > Payments Received)
--
-- receipts.old_receipt_no  Number of the paper / previous-software receipt that an
--                          uploaded receipt was entered from. NULL for all other receipts.
--
-- One new column and one index. No existing row is changed.
-- =====================================================================

ALTER TABLE receipts ADD COLUMN IF NOT EXISTS old_receipt_no VARCHAR(40);

-- The same old receipt cannot be entered twice in one academic year
CREATE UNIQUE INDEX IF NOT EXISTS ux_receipts_old_no ON receipts (school_id, session_id, lower(old_receipt_no))
  WHERE old_receipt_no IS NOT NULL;
