export const DEFAULT_PAYOUT_RATES = Object.freeze({
  broker: 45,
  manager: 5,
  director: 2.5
});

export function calculatePayoutAmount(netAmount, rate) {
  const net = Number(netAmount);
  const percentage = Number(rate);
  if (!Number.isFinite(net) || net < 0) throw new TypeError('Valor líquido inválido.');
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100)
    throw new TypeError('Percentual de repasse deve estar entre 0 e 100%.');
  return Math.round((net * percentage / 100 + Number.EPSILON) * 100) / 100;
}

export function agencyPayoutRates() {
  const combinedRate = 50;
  const brokerRate = Math.round((combinedRate * 2 / 3) * 10000) / 10000;
  const agencyRate = Math.round((combinedRate - brokerRate) * 10000) / 10000;
  return { broker: brokerRate, agency: agencyRate };
}
