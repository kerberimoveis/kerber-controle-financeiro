import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { calculateInvoiceNet, validateInvoiceUpdate, INVOICE_STATUSES } from '../lib/invoices.js';
import { canAdvanceInvoiceStatus, normalizeInvoiceStatus } from '../supabase/functions/_shared/invoices.js';

const js = fs.readFileSync(new URL('../public/assets/js/app.js', import.meta.url), 'utf8');
const css = fs.readFileSync(new URL('../public/assets/css/app.css', import.meta.url), 'utf8');
const api = fs.readFileSync(new URL('../supabase/functions/financeiro-api/index.ts', import.meta.url), 'utf8');

test('permite apenas avançar uma etapa da nota por vez e normaliza estados antigos', () => {
  assert.equal(canAdvanceInvoiceStatus('aguardando_pedido', 'aguardando_pedido'), true);
  assert.equal(canAdvanceInvoiceStatus('aguardando_pedido', 'pedido_recebido'), true);
  assert.equal(canAdvanceInvoiceStatus('pedido_recebido', 'aguardando_pagamento'), true);
  assert.equal(canAdvanceInvoiceStatus('aguardando_pedido', 'aguardando_pagamento'), false);
  assert.equal(canAdvanceInvoiceStatus('aguardando_pagamento', 'pedido_recebido'), false);
  assert.equal(canAdvanceInvoiceStatus('status_invalido', 'aguardando_pedido'), false);
  assert.equal(normalizeInvoiceStatus('aguardando_emissao'), 'pedido_recebido');
  assert.equal(normalizeInvoiceStatus('nota_emitida'), 'aguardando_pagamento');
  assert.equal(canAdvanceInvoiceStatus('nota_emitida', 'aguardando_pagamento'), true);
});

test('renderiza os dois cartões de nota lado a lado na estrutura atual', () => {
  assert.match(js, /invoice-notes-grid/);
  assert.match(js, /slots\.map\(slot=>.*invoiceNoteView\(sale,slot\)/);
  assert.match(js, /function invoiceNoteView\(sale,slot\)/);
  assert.match(css, /\.invoice-notes-grid\{[\s\S]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(js, /nf-horizontal|nf-pair-viewport|nf-pair|nf-sale/);
  assert.doesNotMatch(css, /nf-pair-viewport|nf-horizontal-item|nf-pair|nf-sale/);
});

test('color coding cobre todos os estados e é ativado nos cartões preenchidos e vazios', () => {
  for (const status of ['aguardando_pedido','pedido_recebido','aguardando_pagamento','aguardando_repasse','finalizado']) {
    assert.ok(css.includes(`.invoice-note[data-invoice-status="${status}"]`), `cor ausente para ${status}`);
  }
  assert.ok(js.includes('data-invoice-status="\'+esc(inv.status)+\'"'));
  assert.match(js, /data-invoice-status="aguardando_pedido"/);
  assert.match(js, /card\.dataset\.invoiceStatus=select\.value/);
});

test('Aguardando Pagamento exige clique explícito em Salvar Nota', () => {
  assert.match(js, />Salvar Nota</);
  assert.match(js, /data-save-invoice/);
  assert.doesNotMatch(js, /retryInvoiceStatus/);
  const saveStatus = js.slice(js.indexOf('async function saveInvoiceStatus'), js.indexOf('async function persistInvoiceStatus'));
  assert.match(saveStatus, /status==='aguardando_pagamento'[\s\S]*?return;/);
  const awaitingBlock = saveStatus.split("if(status==='aguardando_pagamento')")[1]?.split("if(!invoiceStatusHasRequiredData")[0] || '';
  assert.doesNotMatch(awaitingBlock, /persistInvoiceStatus/);
  assert.match(js, /async function saveInvoice\(event,id\)/);
  assert.match(js, /invoiceStatusHasRequiredData\(form,status\)/);
});

test('validação da Nota Nº bloqueia o envio sem deixar botão permanentemente desabilitado', () => {
  const start = js.indexOf('async function saveInvoice(event,id)');
  const end = js.indexOf('async function deleteInvoice', start);
  const fn = js.slice(start, end);
  assert.ok(fn.indexOf('getInvoiceFormData(form)') < fn.indexOf("submitButton.disabled=true"));
  assert.match(fn, /if\(!f\)return/);
  assert.match(fn, /finally\{[\s\S]*submitButton\.disabled=false/);
});

test('a confirmação de recebimento impede envio duplicado e exibe estado de processamento', () => {
  const start = js.indexOf('async function markInvoicePaid(event,id)');
  const end = js.indexOf('const payoutRecipients', start);
  const fn = js.slice(start, end);
  assert.match(fn, /invoicePending\.has\(id\)/);
  assert.match(fn, /invoicePending\.add\(id\)/);
  assert.match(fn, /button\.disabled=true/);
  assert.match(fn, /finally\{invoicePending\.delete\(id\)/);
});

test('cria as duas posições de nota automaticamente para cada nova venda', () => {
  assert.match(api, /VALUES\s*\(\$\{inserted\[0\]\.id\}, 1, 'aguardando_pedido'\), \(\$\{inserted\[0\]\.id\}, 2, 'aguardando_pedido'\)/);
});

test('permite excluir apenas a Nota Nº 2 e preserva notas recebidas ou vinculadas a adiantamentos', () => {
  assert.match(js, /api\('invoices\.delete',\{invoiceId:id\}\)/);
  assert.match(api, /case "invoices\.delete"/);
  assert.match(api, /Somente a Nota Nº 2 pode ser excluída/);
  assert.match(api, /current\.paid/);
  assert.match(api, /financeiro\.advances WHERE invoice_id = \$\{id\}/);
  assert.match(api, /financeiro\.advance_deductions WHERE invoice_id = \$\{id\}/);
});

test('bloqueia corrida entre edição de nota e confirmação de recebimento', () => {
  const updateBlock = api.slice(api.indexOf('case "invoices.update"'), api.indexOf('case "invoices.delete"'));
  assert.match(updateBlock, /FROM financeiro\.invoices WHERE id = \$\{id\} FOR UPDATE/);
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

test('exige todos os dados fiscais em Aguardando Pagamento', () => {
  assert.match(validateInvoiceUpdate({status:INVOICE_STATUSES.AWAITING_PAYMENT}), /informe data, número, valor e imposto/);
  assert.equal(validateInvoiceUpdate({status:INVOICE_STATUSES.AWAITING_PAYMENT,date:'2026-12-16',number:'123',gross:1000,taxRate:6}), null);
});

test('não permite marcar paga pela edição comum', () => {
  assert.equal(validateInvoiceUpdate({status:INVOICE_STATUSES.PAID}), 'Status inválido.');
});

test('rejeita valor bruto ou imposto inválidos', () => {
  assert.match(validateInvoiceUpdate({status:INVOICE_STATUSES.AWAITING_ORDER,gross:-1}), /Valor da nota inválido/);
  assert.match(validateInvoiceUpdate({status:INVOICE_STATUSES.AWAITING_ORDER,taxRate:101}), /Imposto deve estar entre/);
});

test('usa máscara de moeda e porcentagem nos campos da nota', () => {
  assert.match(js, /data-invoice-format="brl"/);
  assert.match(js, /data-invoice-format="percent"/);
  assert.match(js, /function setupInvoiceNumberFields/);
  assert.match(js, /style:'currency', currency:'BRL'/);
  assert.match(js, /Informe um imposto entre 0 e 100%/);
});
