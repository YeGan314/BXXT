-- Reimbursement tracker schema (PostgreSQL 18+)
-- Safe to run on empty DB. If you want re-run, drop tables first.

CREATE TABLE IF NOT EXISTS departments (
  name text PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS expense_types (
  name text PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS expenses (
  id bigserial PRIMARY KEY,

  reimburser text NOT NULL,
  year int NOT NULL CHECK (year >= 2000 AND year <= 2100),
  month int NOT NULL CHECK (month >= 1 AND month <= 12),
  trip_date date NOT NULL,

  project text NOT NULL DEFAULT '',
  content text NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),

  is_paid boolean NOT NULL DEFAULT false,
  department text NOT NULL REFERENCES departments(name) ON UPDATE CASCADE,
  type text NOT NULL REFERENCES expense_types(name) ON UPDATE CASCADE,
  submitted_finance boolean NOT NULL DEFAULT false,

  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expenses_year_month ON expenses(year, month);
CREATE INDEX IF NOT EXISTS idx_expenses_trip_date ON expenses(trip_date);
CREATE INDEX IF NOT EXISTS idx_expenses_reimburser ON expenses(reimburser);
CREATE INDEX IF NOT EXISTS idx_expenses_project ON expenses(project);
CREATE INDEX IF NOT EXISTS idx_expenses_department ON expenses(department);
CREATE INDEX IF NOT EXISTS idx_expenses_type ON expenses(type);
CREATE INDEX IF NOT EXISTS idx_expenses_paid_finance ON expenses(is_paid, submitted_finance);

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_expenses_updated_at ON expenses;
CREATE TRIGGER trg_expenses_updated_at
BEFORE UPDATE ON expenses
FOR EACH ROW
EXECUTE PROCEDURE set_updated_at();

-- Seed dictionaries (idempotent)
INSERT INTO departments(name) VALUES
('销售三部'),
('大数据部门'),
('管理部')
ON CONFLICT DO NOTHING;

INSERT INTO expense_types(name) VALUES
('差旅费'),
('招待费'),
('聚餐费')
ON CONFLICT DO NOTHING;

