import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeInvoiceStatus, canAdvanceInvoiceStatus, EDITABLE_INVOICE_STATUSES } from '../supabase/functions/_shared/invoices.js';

test('compatibilidade com notas antigas e avanço de status', () => {
  assert.equal(normalizeInvoiceStatus('aguardando_emissao'), 'pedido_recebido');
  assert.ok(EDITABLE_INVOICE_STATUSES.includes('pedido_recebido'));
  assert.equal(canAdvanceInvoiceStatus('aguardando_pedido', 'pedido_recebido'), true);
  assert.equal(canAdvanceInvoiceStatus('aguardando_emissao', 'nota_emitida'), true);
  assert.equal(canAdvanceInvoiceStatus('pedido_recebido', 'nota_emitida'), true);
  assert.equal(canAdvanceInvoiceStatus('nota_emitida', 'aguardando_pagamento'), true);
  assert.equal(canAdvanceInvoiceStatus('nota_emitida', 'aguardando_pedido'), false);
  assert.equal(canAdvanceInvoiceStatus('aguardando_pedido', 'aguardando_pagamento'), false);
});
