export const EDITABLE_INVOICE_STATUSES = Object.freeze([
  "aguardando_pedido",
  "pedido_recebido",
  "nota_emitida",
  "aguardando_pagamento",
]);

export function canAdvanceInvoiceStatus(current, next) {
  const currentIndex = EDITABLE_INVOICE_STATUSES.indexOf(current);
  const nextIndex = EDITABLE_INVOICE_STATUSES.indexOf(next);
  return currentIndex >= 0 && nextIndex >= currentIndex && nextIndex <= currentIndex + 1;
}
