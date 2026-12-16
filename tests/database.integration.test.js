import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import pg from 'pg';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, options: '-c search_path=financeiro' });

test('PostgreSQL: duas notas independentes, transições e confirmação de pagamento', async () => {
  await pool.query(await fs.readFile(new URL('../schema.sql', import.meta.url), 'utf8'));
  const admin = await pool.query(
    "INSERT INTO administrators (name,email,password_hash) VALUES ('Teste integração','teste-integracao@exemplo.invalid','hash') RETURNING id"
  );
  const brokerage = await pool.query("SELECT id FROM brokerages WHERE name='Canoas'");
  const sale = await pool.query(
    `INSERT INTO sales (signature_date,brokerage_id,client_name,development,gvv,commission_rate)
     VALUES (CURRENT_DATE,$1,'Cliente de teste','Empreendimento teste',300000,5) RETURNING id`,
    [brokerage.rows[0].id]
  );
  const saleId = sale.rows[0].id;
  const nf1 = await pool.query(
    "INSERT INTO invoices (sale_id,invoice_slot) VALUES ($1,1) RETURNING id", [saleId]
  );
  const nf2 = await pool.query(
    "INSERT INTO invoices (sale_id,invoice_slot) VALUES ($1,2) RETURNING id", [saleId]
  );
  assert.notEqual(nf1.rows[0].id, nf2.rows[0].id);
  await pool.query("UPDATE invoices SET status='pedido_recebido' WHERE id=$1", [nf1.rows[0].id]);
  await pool.query(
    `UPDATE invoices SET invoice_date=CURRENT_DATE,invoice_number='TEST-NF-001',
      gross_amount=10000,tax_rate=6,status='aguardando_pagamento' WHERE id=$1`,
    [nf1.rows[0].id]
  );
  await pool.query(
    `UPDATE invoices SET paid=TRUE,status='paga',received_at=CURRENT_DATE
     WHERE id=$1 AND status='aguardando_pagamento'`,
    [nf1.rows[0].id]
  );
  const states = await pool.query(
    'SELECT invoice_slot,status,paid,received_at FROM invoices WHERE sale_id=$1 ORDER BY invoice_slot',
    [saleId]
  );
  assert.equal(states.rows[0].status, 'paga');
  assert.equal(states.rows[0].paid, true);
  assert.ok(states.rows[0].received_at);
  assert.equal(states.rows[1].status, 'aguardando_pedido');
  assert.equal(states.rows[1].paid, false);
  await pool.query(
    "INSERT INTO audit_log (administrator_id,action,entity_type,entity_id) VALUES ($1,'mark_paid','invoice',$2)",
    [admin.rows[0].id, nf1.rows[0].id]
  );
  const audit = await pool.query("SELECT COUNT(*)::int AS n FROM audit_log WHERE entity_id=$1", [nf1.rows[0].id]);
  assert.equal(audit.rows[0].n, 1);
  await pool.query('DELETE FROM sales WHERE id=$1', [saleId]);
  await pool.query('DELETE FROM administrators WHERE id=$1', [admin.rows[0].id]);
});

test.after(async () => { await pool.end(); });
