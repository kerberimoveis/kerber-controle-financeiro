import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { calculateInvoiceNet, validateInvoiceUpdate, INVOICE_STATUSES } from '../lib/invoices.js';
import { canAdvanceInvoiceStatus, normalizeInvoiceStatus } from '../supabase/functions/_shared/invoices.js';

test('permite apenas avançar uma etapa da nota por vez', () => {
  assert.equal(canAdvanceInvoiceStatus('aguardando_pedido', 'aguardando_pedido'), true);
  assert.equal(canAdvanceInvoiceStatus('aguardando_pedido', 'pedido_recebido'), true);
  assert.equal(canAdvanceInvoiceStatus('pedido_recebido', 'nota_emitida'), true);
  assert.equal(canAdvanceInvoiceStatus('nota_emitida', 'aguardando_pagamento'), true);
  assert.equal(canAdvanceInvoiceStatus('aguardando_pedido', 'nota_emitida'), false);
  assert.equal(canAdvanceInvoiceStatus('aguardando_pedido', 'aguardando_pagamento'), false);
  assert.equal(canAdvanceInvoiceStatus('nota_emitida', 'pedido_recebido'), false);
  assert.equal(canAdvanceInvoiceStatus('status_invalido', 'aguardando_pedido'), false);
  assert.equal(normalizeInvoiceStatus('aguardando_emissao'), 'pedido_recebido');
  assert.equal(canAdvanceInvoiceStatus('aguardando_emissao', 'nota_emitida'), true);
});

test('renderiza as duas notas em uma nova estrutura visual independente', () => {
  const js = fs.readFileSync(new URL('../public/assets/js/app.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../public/assets/css/app.css', import.meta.url), 'utf8');

  assert.match(js, /invoice-notes-grid/);
  assert.match(js, /const slots=\[note1,note2\]/);
  assert.match(js, /invoiceNoteView\(sale,slot\)/);
  assert.doesNotMatch(js, /nf-horizontal|nf-pair-viewport|nf-pair|nf-sale/);
  assert.match(css, /\.invoice-notes-grid\{[\s\S]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(css, /nf-pair-viewport|nf-horizontal-item|nf-pair|nf-sale/);
});

test('exibe notas emitidas recentes em lista plana, sem agrupá-las por venda', () => {
  const js = fs.readFileSync(new URL('../public/assets/js/app.js', import.meta.url), 'utf8');

  assert.match(js, /issuedRows=all\.filter/);
  assert.match(js, /issuedRows\.map\(item=>\{\s*return renderIssuedInvoiceItem\(item\)/);
  assert.match(js, /function renderIssuedInvoiceItem\(item\)/);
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

test('usa máscara de moeda e porcentagem nos campos da nota', () => {
  const js = fs.readFileSync(new URL('../public/assets/js/app.js', import.meta.url), 'utf8');
  assert.match(js, /data-invoice-format="brl"/);
  assert.match(js, /data-invoice-format="percent"/);
  assert.match(js, /function setupInvoiceNumberFields/);
  assert.match(js, /style:'currency', currency:'BRL'/);
  assert.match(js, /Informe um imposto entre 0 e 100%/);
});
