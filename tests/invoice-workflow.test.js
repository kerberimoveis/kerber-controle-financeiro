import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { calculateInvoiceNet, validateInvoiceUpdate, INVOICE_STATUSES } from '../lib/invoices.js';

test('renderiza as duas notas como itens irmãos de uma grade limpa', () => {
  const js = fs.readFileSync(new URL('../public/assets/js/app.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../public/assets/css/app.css', import.meta.url), 'utf8');

  assert.match(js, /<div class="nf-pair"><div class="nf-invoice" data-slot="1">/);
  assert.match(js, /<div class="nf-invoice" data-slot="2">/);
  assert.doesNotMatch(js, /nf-horizontal|nf-pair-viewport|min-width:680px/);
  assert.match(css, /#invoiceControlList \.nf-pair\{[\s\S]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(css, /nf-pair-viewport|nf-horizontal-item|min-width:680px/);
});

test('calcula valor líquido da nota com imposto percentual', () => {
  assert.equal(calculateInvoiceNet(10000, 6), 9400);
  assert.equal(calculateInvoiceNet(123.45, 10), 111.11);
  assert.equal(calculateInvoiceNet(0, 0), 0);
});

test('rejeita alíquotas fora de 0 a 100%', () => {
  assert.throws(() => calculateInvoiceNet(100, -1), /Alíquota inválida/);
  assert.throws(() => calculateInvoiceNet(100, 100.01), /Alíquota inválida/);
});

test('aceita fluxo antes de emitir nota sem exigir dados fiscais', () => {
  assert.equal(validateInvoiceUpdate({status:INVOICE_STATUSES.AWAITING_ORDER}), null);
  assert.equal(validateInvoiceUpdate({status:INVOICE_STATUSES.ORDER_RECEIVED}), null);
});

test('exige todos os dados fiscais ao marcar nota emitida', () => {
  assert.match(validateInvoiceUpdate({status:INVOICE_STATUSES.ISSUED}), /informe data, número, valor e imposto/);
  assert.equal(validateInvoiceUpdate({status:INVOICE_STATUSES.ISSUED,date:'2026-12-16',number:'NF-123',gross:1000,taxRate:6}), null);
});

test('não permite marcar paga pela edição comum', () => {
  assert.equal(validateInvoiceUpdate({status:INVOICE_STATUSES.PAID}), 'Status inválido.');
});

test('rejeita valor bruto ou imposto inválidos', () => {
  assert.match(validateInvoiceUpdate({status:INVOICE_STATUSES.AWAITING_ORDER,gross:-1}), /Valor da nota inválido/);
  assert.match(validateInvoiceUpdate({status:INVOICE_STATUSES.AWAITING_ORDER,taxRate:101}), /Imposto deve estar entre/);
});
