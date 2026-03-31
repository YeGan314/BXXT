-- Reset schema objects in the current database, then re-init.
-- Run this in the target DB (you said: database = postgres).

BEGIN;

-- Drop trigger first (table drop would cascade too, but explicit is clearer)
DROP TRIGGER IF EXISTS trg_expenses_updated_at ON expenses;

-- Drop tables (order matters because of FK)
DROP TABLE IF EXISTS expenses;
DROP TABLE IF EXISTS departments;
DROP TABLE IF EXISTS expense_types;

-- Drop function
DROP FUNCTION IF EXISTS set_updated_at();

COMMIT;

-- Recreate
\i db/init.sql

