export const INVOICE_STATUSES = Object.freeze({
  AWAITING_ORDER: 'aguardando_pedido',
  ORDER_RECEIVED: 'pedido_recebido',
  ISSUED: 'nota_emitida',
  AWAITING_PAYMENT: 'aguardando_pagamento',
  PAID: 'paga'
});

export function calculateInvoiceNet(grossAmount, taxRate) {
  const gross = Number(grossAmount);
  const tax = Number(taxRate);
  if (!Number.isFinite(gross) || gross < 0) throw new TypeError('Valor bruto inválido.');
  if (!Number.isFinite(tax) || tax < 0 || tax > 100) throw new TypeError('Alíquota inválida.');
  return Math.round((gross * (1 - tax / 100) + Number.EPSILON) * 100) / 100;
}

export function validateInvoiceUpdate({ status, date, number, gross, taxRate }) {
  const allowed = Object.values(INVOICE_STATUSES).filter(value => value !== INVOICE_STATUSES.PAID);
  if (!allowed.includes(status)) return 'Status inválido.';
  if (gross !== null && gross !== undefined && gross !== '' && (!Number.isFinite(Number(gross)) || Number(gross) < 0))
    return 'Valor da nota inválido.';
  if (taxRate !== null && taxRate !== undefined && taxRate !== '' && (!Number.isFinite(Number(taxRate)) || Number(taxRate) < 0 || Number(taxRate) > 100))
    return 'Imposto deve estar entre 0 e 100%.';
  if ([INVOICE_STATUSES.ISSUED, INVOICE_STATUSES.AWAITING_PAYMENT].includes(status) &&
      (!date || !String(number || '').trim() || gross === null || gross === undefined || gross === '' || taxRate === null || taxRate === undefined || taxRate === ''))
    return 'Para registrar a nota emitida, informe data, número, valor e imposto.';
  return null;
}
