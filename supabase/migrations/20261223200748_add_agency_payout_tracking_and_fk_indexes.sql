-- Registro versionado da migration já aplicada no projeto Supabase de produção.
ALTER TABLE financeiro.invoices
  ADD COLUMN IF NOT EXISTS agency_payout_rate NUMERIC(7,4)
    CHECK (agency_payout_rate IS NULL OR (agency_payout_rate >= 0 AND agency_payout_rate <= 100)),
  ADD COLUMN IF NOT EXISTS agency_payout_amount NUMERIC(14,2)
    CHECK (agency_payout_amount IS NULL OR agency_payout_amount >= 0);

CREATE INDEX IF NOT EXISTS advances_person_id_idx
  ON financeiro.advances(person_id);
CREATE INDEX IF NOT EXISTS advances_invoice_id_idx
  ON financeiro.advances(invoice_id);
CREATE INDEX IF NOT EXISTS advance_deductions_invoice_id_idx
  ON financeiro.advance_deductions(invoice_id);
CREATE INDEX IF NOT EXISTS sales_broker_id_idx
  ON financeiro.sales(broker_id);
CREATE INDEX IF NOT EXISTS sales_builder_id_idx
  ON financeiro.sales(builder_id);
CREATE INDEX IF NOT EXISTS sales_development_id_idx
  ON financeiro.sales(development_id);
CREATE INDEX IF NOT EXISTS payout_people_brokerage_id_idx
  ON financeiro.payout_people(brokerage_id);
CREATE INDEX IF NOT EXISTS audit_log_administrator_id_idx
  ON financeiro.audit_log(administrator_id);
CREATE INDEX IF NOT EXISTS system_settings_updated_by_idx
  ON financeiro.system_settings(updated_by);
CREATE INDEX IF NOT EXISTS advances_created_by_idx
  ON financeiro.advances(created_by);
