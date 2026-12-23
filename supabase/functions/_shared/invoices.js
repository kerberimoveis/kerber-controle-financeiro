export const EDITABLE_INVOICE_STATUSES = Object.freeze([
  "aguardando_pedido",
  "pedido_recebido",
  "aguardando_pagamento",
]);

const LEGACY_INVOICE_STATUSES = Object.freeze({
  aguardando_emissao: "pedido_recebido",
  nota_emitida: "aguardando_pagamento",
});

export function normalizeInvoiceStatus(status) {
  const normalized = String(status ?? "").trim();
  return LEGACY_INVOICE_STATUSES[normalized] || normalized;
}

export function canAdvanceInvoiceStatus(current, next) {
  const currentIndex = EDITABLE_INVOICE_STATUSES.indexOf(normalizeInvoiceStatus(current));
  const nextIndex = EDITABLE_INVOICE_STATUSES.indexOf(normalizeInvoiceStatus(next));
  return currentIndex >= 0 && nextIndex >= currentIndex && nextIndex <= currentIndex + 1;
}
