import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { agencyPayoutRates, calculatePayoutAmount, DEFAULT_PAYOUT_RATES } from '../supabase/functions/_shared/payments.js';

test('calcula repasses sobre o valor líquido da nota', () => {
  assert.equal(calculatePayoutAmount(9400, DEFAULT_PAYOUT_RATES.broker), 4230);
  assert.equal(calculatePayoutAmount(9400, DEFAULT_PAYOUT_RATES.manager), 470);
  assert.equal(calculatePayoutAmount(9400, DEFAULT_PAYOUT_RATES.director), 235);
  assert.equal(calculatePayoutAmount(0.1, 50), 0.05);
});

test('divide os 50% destinados ao corretor e agenciador na proporção de dois para um', () => {
  const rates = agencyPayoutRates();
  assert.deepEqual(rates, { broker: 33.3333, agency: 16.6667 });
  assert.equal(Number((rates.broker + rates.agency).toFixed(4)), 50);
  assert.equal(calculatePayoutAmount(9400, rates.broker), 3133.33);
  assert.equal(calculatePayoutAmount(9400, rates.agency), 1566.67);
  assert.equal(calculatePayoutAmount(9400, rates.broker) + calculatePayoutAmount(9400, rates.agency), 4700);
});

test('rejeita valor líquido ou percentual de repasse inválidos', () => {
  assert.throws(() => calculatePayoutAmount(-1, 45), /Valor líquido inválido/);
  assert.throws(() => calculatePayoutAmount(100, -1), /Percentual de repasse/);
  assert.throws(() => calculatePayoutAmount(100, 100.01), /Percentual de repasse/);
});

test('exibe notas recebidas na aba Pagamentos com percentuais ajustáveis', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../public/assets/js/app.js', import.meta.url), 'utf8');
  const api = fs.readFileSync(new URL('../supabase/functions/financeiro-api/index.ts', import.meta.url), 'utf8');
  const schema = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');

  assert.match(html, /id="tab-payments"/);
  assert.match(html, /name="broker_payout_rate"/);
  assert.match(html, /name="manager_payout_rate"/);
  assert.match(html, /name="director_payout_rate"/);
  assert.match(js, /async function loadPayments/);
  assert.match(api, /i\.invoice_slot/);
  assert.match(js, /payment\.invoice_number/);
  assert.match(js, /Data da nota '\+formatDate\(payment\.invoice_date\)/);
  assert.match(js, /Valor bruto '\+money\(payment\.gross_amount\)/);
  assert.match(js, /openPaymentInvoice\('\+inv\.id/);
  assert.match(js, /oninput="updatePayoutAmount\(this\)"/);
  assert.match(api, /case "payments\.list"/);
  assert.match(api, /case "payments\.markPayout"/);
  assert.match(api, /recipient === "agency"/);
  assert.match(api, /agency_paid_at = NOW\(\)/);
  assert.match(api, /agencyPayoutRate: row\.agency_payout_rate/);
  assert.match(js, /key:'agency',label:'Agenciador'/);
  assert.match(js, /payment\.agency_broker_name/);
  assert.match(api, /WHEN i\.paid THEN 'aguardando_repasse'/);
  assert.match(schema, /broker_payout_amount/);
  assert.match(schema, /manager_paid_at/);
  assert.match(schema, /director_paid_at/);
});


test('confirma recebimento sem parâmetro NULL sem tipo no SQL', async () => {
  const api = fs.readFileSync(new URL('../supabase/functions/financeiro-api/index.ts', import.meta.url), 'utf8');
  const start = api.indexOf('case "invoices.markPaid"');
  const end = api.indexOf('case "advances.list"', start);
  const action = api.slice(start, end);
  assert.match(action, /const hasAgencyBroker = agencyBrokerId !== null && agencyBrokerId !== undefined/);
  assert.match(action, /CASE WHEN \$\{hasAgencyBroker\} THEN/);
  assert.doesNotMatch(action, /\$\{agencyBrokerId\} IS NULL/);
});


test('Pagamentos exibe nomes dos responsáveis vinculados à imobiliária', async () => {
  const js = fs.readFileSync(new URL('../public/assets/js/app.js', import.meta.url), 'utf8');
  const api = fs.readFileSync(new URL('../supabase/functions/financeiro-api/index.ts', import.meta.url), 'utf8');
  assert.match(api, /manager\.name AS manager_name/);
  assert.match(api, /director\.name AS director_name/);
  assert.match(api, /manager\.brokerage_id = s\.brokerage_id/);
  assert.match(api, /director\.brokerage_id IS NULL/);
  assert.match(js, /payment\.manager_name\)\?esc\(payment\.manager_name\)/);
  assert.match(js, /payment\.director_name\)\?esc\(payment\.director_name\)/);
});


test('adiantamento vinculado à nota respeita a participação líquida do beneficiário', () => {
  const api = fs.readFileSync(new URL('../supabase/functions/financeiro-api/index.ts', import.meta.url), 'utf8');
  const js = fs.readFileSync(new URL('../public/assets/js/app.js', import.meta.url), 'utf8');
  assert.match(api, /const share=calculatePayoutAmount\(net,rate\)/);
  assert.match(api, /if\(principal>available\)/);
  assert.match(api, /SUM\(principal\).*financeiro\\.advances WHERE invoice_id=/);
  assert.match(api, /gross_amount,i\.tax_rate/);
  assert.match(js, /function advanceInvoiceShare\(person,invoice\)/);
  assert.match(js, /Sua participação:/);
  assert.match(js, /function advanceAvailableShare\(person,invoice\)/);
  assert.match(js, /input\.max=String\(available\)/);
});
