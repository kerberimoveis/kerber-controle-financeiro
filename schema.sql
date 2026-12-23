-- ATENCAO: ARQUIVO LEGADO (bootstrap inicial).
-- Este SQL NAO representa a estrutura completa atualmente aplicada em producao.
-- O banco recebeu migracoes posteriores (incluindo developments, invoice_categories,
-- system_settings, payout_people, advances, advance_deductions e novas colunas).
-- Consulte README.md e o historico de migracoes do Supabase antes de recriar ambientes.
-- Nao execute isoladamente em uma instalacao existente.

CREATE SCHEMA IF NOT EXISTS financeiro AUTHORIZATION postgres;
REVOKE ALL ON SCHEMA financeiro FROM PUBLIC;
SET search_path TO financeiro;

CREATE TABLE IF NOT EXISTS administrators (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE administrators DROP COLUMN IF EXISTS password_hash;
ALTER TABLE administrators ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS brokerages (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO brokerages (name) VALUES
  ('Canoas'), ('Porto Alegre'), ('Porto Alegre ZS'), ('Viamão')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS brokers (
  id BIGSERIAL PRIMARY KEY,
  brokerage_id BIGINT NOT NULL REFERENCES brokerages(id),
  name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (brokerage_id, name)
);

CREATE TABLE IF NOT EXISTS builders (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS sales (
  id BIGSERIAL PRIMARY KEY,
  signature_date DATE NOT NULL,
  brokerage_id BIGINT NOT NULL REFERENCES brokerages(id),
  broker_id BIGINT REFERENCES brokers(id),
  client_name TEXT NOT NULL,
  builder_id BIGINT REFERENCES builders(id),
  development TEXT NOT NULL,
  cef_signed BOOLEAN NOT NULL DEFAULT FALSE,
  gvv NUMERIC(14,2) NOT NULL CHECK (gvv >= 0),
  commission_rate NUMERIC(7,4) NOT NULL CHECK (commission_rate >= 0),
  gross_commission_override NUMERIC(14,2) CHECK (gross_commission_override >= 0),
  expected_tax_rate NUMERIC(7,4) NOT NULL DEFAULT 0 CHECK (expected_tax_rate >= 0 AND expected_tax_rate <= 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS invoices (
  id BIGSERIAL PRIMARY KEY,
  sale_id BIGINT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  invoice_slot SMALLINT NOT NULL CHECK (invoice_slot IN (1,2)),
  invoice_date DATE,
  invoice_number TEXT,
  gross_amount NUMERIC(14,2) CHECK (gross_amount >= 0),
  tax_rate NUMERIC(7,4) CHECK (tax_rate >= 0 AND tax_rate <= 100),
  received_at DATE,
  status TEXT NOT NULL DEFAULT 'aguardando_pedido' CHECK (status IN ('aguardando_pedido','pedido_recebido','nota_emitida','aguardando_pagamento','paga')),
  paid BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sale_id, invoice_slot),
  CHECK ((paid = FALSE) OR (received_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  administrator_id BIGINT REFERENCES administrators(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id BIGINT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS sales_signature_date_idx ON sales(signature_date);
CREATE INDEX IF NOT EXISTS sales_brokerage_idx ON sales(brokerage_id);
CREATE INDEX IF NOT EXISTS invoices_sale_idx ON invoices(sale_id);
CREATE INDEX IF NOT EXISTS invoices_paid_idx ON invoices(paid);
CREATE INDEX IF NOT EXISTS audit_log_created_idx ON audit_log(created_at DESC);

ALTER TABLE invoices ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'aguardando_pedido' CHECK (status IN ('aguardando_pedido','pedido_recebido','nota_emitida','aguardando_pagamento','paga'));
UPDATE invoices SET status = CASE WHEN paid THEN 'paga' ELSE 'aguardando_pagamento' END WHERE status = 'aguardando_pedido' AND (paid OR invoice_date IS NOT NULL);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS broker_payout_rate NUMERIC(7,4) CHECK (broker_payout_rate >= 0 AND broker_payout_rate <= 100);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS manager_payout_rate NUMERIC(7,4) CHECK (manager_payout_rate >= 0 AND manager_payout_rate <= 100);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS director_payout_rate NUMERIC(7,4) CHECK (director_payout_rate >= 0 AND director_payout_rate <= 100);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS broker_payout_amount NUMERIC(14,2) CHECK (broker_payout_amount >= 0);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS manager_payout_amount NUMERIC(14,2) CHECK (manager_payout_amount >= 0);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS director_payout_amount NUMERIC(14,2) CHECK (director_payout_amount >= 0);
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS broker_paid_at TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS manager_paid_at TIMESTAMPTZ;
ALTER TABLE invoices ADD COLUMN IF NOT EXISTS director_paid_at TIMESTAMPTZ;

-- Defense in depth: the finance schema is private and all its tables use RLS.
ALTER TABLE administrators ENABLE ROW LEVEL SECURITY;
ALTER TABLE brokerages ENABLE ROW LEVEL SECURITY;
ALTER TABLE brokers ENABLE ROW LEVEL SECURITY;
ALTER TABLE builders ENABLE ROW LEVEL SECURITY;
ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON ALL TABLES IN SCHEMA financeiro FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA financeiro FROM PUBLIC;
