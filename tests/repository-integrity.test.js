import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8');
const js = read('../public/assets/js/app.js');
const html = read('../public/index.html');
const api = read('../supabase/functions/financeiro-api/index.ts');
const css = read('../public/assets/css/app.css');

test('todas as operações chamadas pelo frontend têm uma rota correspondente no backend', () => {
  const frontendActions = [...new Set([...js.matchAll(/api\(['"]([^'"]+)['"]/g)].map(match => match[1]))];
  const backendActions = [...api.matchAll(/case "([^"]+)":/g)].map(match => match[1]);
  for (const action of frontendActions) {
    assert.ok(backendActions.includes(action), `Rota backend ausente: ${action}`);
  }
  for (const action of backendActions) {
    assert.ok(frontendActions.includes(action), `Rota sem consumidor frontend (possível legado): ${action}`);
  }
});

test('o agenciador é carregado, salvo, atualizado e exibido na venda', () => {
  assert.match(html, /name="agencyBrokerId"/);
  assert.match(js, /agencyBrokerId\.value=s\.agency_broker_id/);
  assert.match(js, /esc\(s\.agency_broker_name\|\|'—'\)/);
  assert.match(api, /x\.agencyBrokerId/);
  assert.match(api, /agency_broker_id/);
  assert.match(api, /ab\.name AS agency_broker_name/);
});

test('agenciador é incluído nos repasses, no status final e no fluxo de adiantamentos', () => {
  assert.match(api, /agency_broker_id IS NULL OR i\.agency_paid_at IS NOT NULL/);
  assert.match(api, /agency_payout_rate/);
  assert.match(api, /agency_payout_amount/);
  assert.match(api, /agency_paid_at/);
  assert.match(api, /recipient === "agency"/);
  assert.match(api, /WHERE role='broker' AND broker_id=\$\{current\.agency_broker_id\}/);
  assert.match(api, /const isBroker=p\[0\]\.role===\"broker\"&&\(Number\(p\[0\]\.broker_id\)===Number\(current\.broker_id\)\|\|Number\(p\[0\]\.broker_id\)===Number\(current\.agency_broker_id\)\)/);
  assert.match(js, /role==='agency'\?payment\.agency_broker_id:payment\.broker_id/);
  assert.match(js, /Number\(p\.broker_id\)===Number\(i\.agency_broker_id\)/);
});

test('não permite agenciador sem corretor responsável nem o mesmo cadastro nos dois papéis', () => {
  assert.equal((api.match(/Selecione o corretor responsável antes de informar um agenciador/g) || []).length, 2);
  assert.equal((api.match(/O agenciador deve ser diferente do corretor responsável/g) || []).length, 2);
});

test('backend reforça validações de negócio também fora da interface', () => {
  assert.equal((api.match(/validSignatureDate\(x\.signatureDate\)/g) || []).length, 2);
  assert.equal((api.match(/numeric\(x\.commissionRate, "Percentual de comissão", 0, 100\)/g) || []).length, 2);
  assert.match(api, /O número da nota deve conter somente dígitos/);
});

test('venda nova recebe as duas posições de nota sem depender de trigger inexistente', () => {
  assert.match(api, /VALUES\s*\(\$\{inserted\[0\]\.id\}, 1, 'aguardando_pedido'\), \(\$\{inserted\[0\]\.id\}, 2, 'aguardando_pedido'\)/);
});

test('protege o beneficiário de venda depois de existir histórico de pagamentos ou adiantamentos', () => {
  const start = api.indexOf('case "sales.update"');
  const end = api.indexOf('case "sales.delete"', start);
  const update = api.slice(start, end);
  assert.match(update, /SELECT brokerage_id, broker_id, agency_broker_id FROM financeiro\.sales WHERE id = \$\{id\} FOR UPDATE/);
  assert.match(update, /paid OR broker_paid_at IS NOT NULL OR manager_paid_at IS NOT NULL OR director_paid_at IS NOT NULL/);
  assert.match(update, /JOIN financeiro\.invoices i ON i\.id = a\.invoice_id/);
  assert.match(update, /Não é possível trocar a imobiliária, corretor ou agenciador/);
});

test('serializa a criação de adiantamento com os repasses do mesmo beneficiário', () => {
  const start = api.indexOf('case "advances.create"');
  const end = api.indexOf('case "payments.list"', start);
  assert.match(api.slice(start, end), /SELECT \* FROM financeiro\.payout_people WHERE id=\$\{personId\} FOR UPDATE/);
});

test('remoção de vendas permite excluir notas recebidas e limpa repasses e adiantamentos vinculados durante testes', () => {
  const deletion = api.slice(api.indexOf('case "sales.delete"'), api.indexOf('case "sales.setCefSigned"'));
  assert.doesNotMatch(deletion, /invoice\.paid\)\s*throw/);
  assert.doesNotMatch(deletion, /Não é possível excluir seu histórico financeiro/);
  assert.match(deletion, /DELETE FROM financeiro\.advance_deductions/);
  assert.match(deletion, /DELETE FROM financeiro\.advances/);
  assert.match(deletion, /DELETE FROM financeiro\.invoices WHERE sale_id/);
  assert.match(deletion, /temporaryTestMode: true/);
  assert.match(js, /Proteção temporariamente desabilitada para testes/);
});

test('CSS de botão de salvar nota e regra de cor existem para estados persistidos', () => {
  assert.match(css, /\.invoice-note\[data-invoice-status\]/);
  assert.match(css, /\.invoice-note\[data-invoice-status="aguardando_pagamento"\]/);
  assert.match(css, /\.invoice-note\[data-invoice-status="aguardando_repasse"\]/);
  assert.match(css, /\.save-invoice-button/);
});

test('CSS mantém blocos balanceados e não carrega classes da interface antiga', () => {
  const cleanCss = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"]*"|'[^']*'/g, '');
  let depth = 0;
  for (const char of cleanCss) {
    if (char === '{') depth++;
    if (char === '}') depth--;
    assert.ok(depth >= 0, 'CSS contém fechamento de bloco sem abertura');
  }
  assert.equal(depth, 0, 'CSS contém blocos sem fechamento');
  assert.doesNotMatch(css, /\.invoice-card\b|\.invoice-payouts\b|\.invoice-sale-summary\b|\.invoice-sort-control\b|\.settings-heading\b|\.tabs\b/);
});

test('a interface não mantém a ação de atualização automática dos campos fiscais', () => {
  assert.doesNotMatch(js, /retryInvoiceStatus/);
  assert.doesNotMatch(js, /onchange="retryInvoiceStatus/);
});


test('Pagamentos utiliza expansão e recolhimento acessível por nota', () => {
  assert.match(js, /const expandedPaymentInvoices=new Set\(\)/);
  assert.match(js, /function togglePaymentInvoice\(invoiceId,event\)/);
  assert.match(js, /function handlePaymentInvoiceKeydown\(invoiceId,event\)/);
  assert.match(js, /payment-invoice-expanded/);
  assert.match(js, /aria-expanded=.*expanded/);
  assert.match(css, /\.payment-invoice-details\{display:none\}/);
  assert.match(css, /\.payment-invoice-expanded \.payment-invoice-details\{display:block\}/);
});

test('visão geral de adiantamentos apresenta saldos, beneficiários e histórico filtrável antes do formulário', () => {
  const advances = html.slice(html.indexOf('<section id="tab-advances"'), html.indexOf('<section id="tab-new"'));
  assert.ok(advances.indexOf('id="advanceOverview"') < advances.indexOf('id="advanceBeneficiaries"'));
  assert.ok(advances.indexOf('id="advanceBeneficiaries"') < advances.indexOf('id="advanceList"'));
  assert.ok(advances.indexOf('id="advanceList"') < advances.indexOf('<h2>Novo adiantamento</h2>'));
  for (const id of ['advanceHistoryBrokerage','advanceHistoryPerson','advanceHistoryFrom','advanceHistoryTo']) {
    assert.ok(advances.includes('id="'+id+'"'), 'Filtro ausente: '+id);
  }
  assert.match(js, /function renderAdvanceOverview\(\)/);
  assert.match(js, /function advanceFilteredRows\(\)/);
  assert.match(js, /a\.balance/);
  assert.match(api, /greatest\(0,a\.total-coalesce\(\(SELECT sum\(d\.amount\)/);
  assert.match(api, /COALESCE\(p\.brokerage_id,pb\.brokerage_id\)/);
  assert.match(css, /\.advance-kpi-grid/);
  assert.match(css, /\.advance-beneficiary-grid/);
  assert.match(css, /@media\(max-width:650px\)/);
});
test('pagamentos compactos consolidam status da venda com todos os beneficiários aplicáveis e contagem por pessoa', () => {
  assert.match(js, /const applicablePaymentRecipients=payment=>payoutRecipients\.filter/);
  assert.match(js, /payments\.reduce\(\(total,payment\)=>total\+applicablePaymentRecipients\(payment\)\.filter\(recipient=>!payment\[recipient\.paidField\]\)\.length,0\)/);
  assert.match(js, /payments\.reduce\(\(total,payment\)=>total\+applicablePaymentRecipients\(payment\)\.filter\(recipient=>Boolean\(payment\[recipient\.paidField\]\)\)\.length,0\)/);
  assert.match(js, /const applicableRecipients=payoutRecipients\.filter/);
  assert.match(js, /applicableRecipients\.every\(recipient=>Boolean\(payment\[recipient\.paidField\]\)\)/);
  assert.match(js, /allRecipientsPaid\?'is-finalized':'is-pending'/);
  assert.match(js, /allRecipientsPaid\?'FINALIZADA':'PENDENTE'/);
  assert.match(css, /\.payment-invoice-card\.is-pending/);
  assert.match(css, /\.payment-invoice-card\.is-finalized/);
  assert.match(html, /pagamentos-status-consolidado-1/);
});

test('adiantamentos vinculados respeitam o saldo acumulado da comissão por beneficiário e nota', () => {
  assert.match(js, /function advanceAlreadyGranted\(person,invoice\)/);
  assert.match(js, /Number\(a\.person_id\)===Number\(person\.id\)&&Number\(a\.invoice_id\)===Number\(invoice\.id\)/);
  assert.match(js, /function advanceAvailableShare\(person,invoice\)/);
  assert.match(js, /principal>advanceAvailableShare\(p,inv\)/);
  assert.match(js, /Já adiantado nesta nota:/);
  assert.match(api, /SELECT COALESCE\(SUM\(principal\),0\) AS total FROM financeiro\.advances WHERE invoice_id=\$\{invoiceId\} AND person_id=\$\{personId\}/);
  assert.match(api, /const available=Math\.max\(0,Math\.round\(\(share-alreadyGranted\+Number\.EPSILON\)\*100\)\/100\)/);
  assert.match(api, /O adiantamento excede o saldo disponível da comissão deste beneficiário nesta nota/);
  assert.match(api, /WHERE i\.id=\$\{invoiceId\} AND NOT i\.paid[\s\S]*FOR UPDATE OF i/);
});
test('salvar adiantamento preserva referência do formulário durante operações assíncronas', () => {
  const handler=js.slice(js.indexOf("$('#advanceForm').addEventListener('submit'"),js.indexOf("\n});",js.indexOf("$('#advanceForm').addEventListener('submit'"))+4);
  assert.match(handler, /const form=e\.currentTarget/);
  assert.match(handler, /form\.reset\(\)/);
  assert.doesNotMatch(handler, /e\.currentTarget\.reset\(\)/);
});

test('visão geral de adiantamentos mostra capacidade de desconto em notas emitidas não pagas', () => {
  const start=js.indexOf('function renderAdvanceOverview(){');
  const end=js.indexOf('function advanceInvoiceShare',start);
  const view=js.slice(start,end);
  assert.match(view, /Disponível para desconto em notas emitidas/);
  assert.match(view, /advanceData\.invoices/);
  assert.match(view, /Math\.min\(outstanding,capacity\)/);
  assert.doesNotMatch(view, /Total concedido|Já descontado|Abatimentos registrados nos repasses|Total previsto para desconto/);
  assert.match(js, /function advanceInvoiceShare\(person,invoice\)/);
  assert.match(html, /adiantamentos-desconto-notas-pendentes-1/);
});

test('filtros clicáveis mantêm color coding consistente em todas as abas', () => {
  assert.match(js, /button\.className='filter-chip'\+\(selected\?' active':''\)/);
  assert.match(js, /class="filter-chip'\+\(selected\?' active':''\)/);
  assert.match(js, /invoice-status-filter filter-chip/);
  assert.match(js, /filter-option'\+\(input\.checked\?' selected':''\)/);
  assert.match(css, /\.filter-chip\.active/);
  assert.match(css, /\.brokerage-filters button\.active/);
  assert.match(css, /#brokerageFilters button\.active/);
  assert.match(css, /\.filter-options-list \.filter-option\.selected/);
  assert.match(html, /filtros-color-coding-1/);
});


test('filtros de status das notas usam as cores correspondentes a cada etapa', () => {
  assert.match(js, /invoice-status-\'+status/);
  assert.match(css, /data-status="aguardando_pedido".*?#94a3b8/s);
  assert.match(css, /data-status="pedido_recebido".*?#60a5fa/s);
  assert.match(css, /data-status="aguardando_pagamento".*?#fbbf24/s);
  assert.match(css, /data-status="aguardando_repasse".*?#c084fc/s);
  assert.match(css, /data-status="finalizado".*?#4ade80/s);
});

test('resumo de pagamentos mostra quantidades aguardando repasse e finalizados', () => {
  assert.match(js, /Aguardando repasse/);
  assert.match(js, /Finalizados/);
  assert.match(js, /awaitingPayoutCount=payments\.filter\(payment=>!paymentIsFinalized\(payment\)\)\.length/);
  assert.match(js, /finalizedCount=payments\.length-awaitingPayoutCount/);
  assert.doesNotMatch(js, /<small>Notas recebidas<\/small>/);
  assert.doesNotMatch(js, /<small>Total líquido recebido<\/small>/);
});

test('novo adiantamento organiza beneficiários por categoria e imobiliária antes da pessoa', () => {
  assert.match(html, /id="advanceRole"/);
  assert.match(html, /id="advanceBeneficiaryBrokerage"/);
  assert.match(html, /id="advancePerson"/);
  assert.match(js, /function renderAdvanceBeneficiaryOptions\(\)/);
  assert.match(js, /p\.role===role&&p\.brokerage_id/);
  assert.match(js, /p\.role===role&&\(!needsBrokerage\|\|String\(p\.brokerage_id\)===brokerageSelect\.value\)/);
  assert.match(js, /advanceBeneficiaryBrokerage.*addEventListener\('change'/);
});

test('visão geral calcula comissão retida pela imobiliária e soma adiantamentos recuperáveis nas notas emitidas', () => {
  const start=js.indexOf('async function loadHome(force=true){');
  const end=js.indexOf('let inactivityTimer',start);
  const view=js.slice(start,end);
  assert.match(view, /Comissão líquida prevista/);
  assert.match(view, /net\*\(1-payoutRate\/100\)/);
  assert.match(view, /\['Notas emitidas',issuedInvoices\.length\]/);
  assert.match(view, /advanceData|ratesResult\.advances/);
  assert.match(view, /invoiceRecovery/);
  assert.match(view, /row\.companyBase\+Number\(invoiceRecovery\.get/);
  assert.doesNotMatch(view, /Notas aguardando pagamento/);
});
