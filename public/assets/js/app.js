
/* Formatação dos valores do cadastro de venda; a API recebe números sem máscara. */
function parseSaleNumber(value) {
  const s = String(value ?? '').replace(/R\$|%|\s/g, '');
  if (!s) return NaN;
  return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
}
function formatSaleField(input) {
  const n = parseSaleNumber(input.value);
  if (!Number.isFinite(n)) return;
  const format = input.dataset.saleFormat || input.dataset.invoiceFormat;
  input.value = format === 'brl'
    ? n.toLocaleString('pt-BR', {style:'currency', currency:'BRL'})
    : n.toLocaleString('pt-BR', {maximumFractionDigits:4}) + '%';
}
function setupSaleNumberFields() {
  document.querySelectorAll('#saleForm [data-sale-format]').forEach(input => {
    if (input.dataset.saleFormat === 'brl') {
      // Keep the amount in cents while typing, including the decimal separator.
      const currencyMask = () => {
        const digits = input.value.replace(/\D/g, '');
        if (!digits) { input.value = ''; return; }
        const cents = Number(digits);
        if (!Number.isSafeInteger(cents)) return;
        input.value = (cents / 100).toLocaleString('pt-BR', {style:'currency', currency:'BRL'});
        input.setSelectionRange(input.value.length, input.value.length);
      };
      input.addEventListener('input', () => { input.setCustomValidity(''); currencyMask(); });
      input.addEventListener('blur', () => formatSaleField(input));
      return;
    }
    input.addEventListener('focus', () => {
      const n = parseSaleNumber(input.value);
      if (Number.isFinite(n)) input.value = String(n).replace('.', ',');
    });
    input.addEventListener('blur', () => formatSaleField(input));
    input.addEventListener('input', () => input.setCustomValidity(''));
  });
}

function setupInvoiceNumberFields(root=document) {
  root.querySelectorAll('[data-invoice-format]').forEach(input => {
    if (input.dataset.invoiceFormat === 'brl') {
      const currencyMask = () => {
        const digits = input.value.replace(/\D/g, '');
        if (!digits) { input.value = ''; return; }
        const cents = Number(digits);
        if (!Number.isSafeInteger(cents)) return;
        input.value = (cents / 100).toLocaleString('pt-BR', {style:'currency', currency:'BRL'});
        input.setSelectionRange(input.value.length, input.value.length);
      };
      input.addEventListener('input', () => { input.setCustomValidity(''); currencyMask(); });
      input.addEventListener('blur', () => formatSaleField(input));
      return;
    }
    input.addEventListener('focus', () => {
      const n = parseSaleNumber(input.value);
      if (Number.isFinite(n)) input.value = String(n).replace('.', ',');
    });
    input.addEventListener('blur', () => formatSaleField(input));
    input.addEventListener('input', () => input.setCustomValidity(''));
  });
}

const $=s=>document.querySelector(s);let lookups={brokerages:[],brokers:[],builders:[]},sales=[];
let settingsCache={},catalogRows=[];
let lookupsLoaded=false,settingsLoaded=false,salesLoaded=false,homeData=null;
const catalogCache={},catalogLoaded={},adminCache={data:null,loaded:false},auditCache={data:null,loaded:false};
const expandedInvoiceSales=new Set(); const expandedPaymentInvoices=new Set();

const supabaseClient=window.supabase.createClient('https://onspunarilnyylvjxacs.supabase.co','sb_publishable_ndBT9AvNuVgLMjCm_8S2ng_gEAG4cyV',{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
function localDateISO(){const d=new Date();const y=d.getFullYear();const m=String(d.getMonth()+1).padStart(2,'0');const day=String(d.getDate()).padStart(2,'0');return y+'-'+m+'-'+day;}
function applySignatureDateLimit(){const input=$('#saleForm')?.elements?.signatureDate;if(input)input.max=localDateISO();}const formatDate=v=>{if(!v)return '—';const p=String(v).slice(0,10).split('-');return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:'—'};
// Cache de leitura por sessão; alterações invalidam os dados financeiros.
const financeReadCache=new Map();
const financeReadActions=new Set(['lookups','settings.get','sales.list','catalog.list','admins.list','audit.list','advances.list','payments.list','receipts.list']);
async function api(action,payload={}){
 const read=financeReadActions.has(action);
 const key=action+':'+JSON.stringify(payload);
 if(read&&financeReadCache.has(key))return financeReadCache.get(key);
 if(!read){
  const result=await requestFinanceiro(action,payload);
  if(action!=='session'&&action!=='receipts.open'){
   financeReadCache.clear();
   // Notas alteram os valores e a elegibilidade dos repasses.
   // Recarregar Pagamentos na próxima abertura, sem perder a edição em Notas.
   if(action.startsWith('invoices.')||action.startsWith('sales.')){
    paymentCache=null;
    salesLoaded=false;
    homeData=null;
   }
   notifyFinanceChange();
  }
  return result;
 }
 const pending=requestFinanceiro(action,payload);
 financeReadCache.set(key,pending);
 try{return await pending}catch(error){if(financeReadCache.get(key)===pending)financeReadCache.delete(key);throw error}
}
async function requestFinanceiro(action,payload={}){const {data,error}=await supabaseClient.functions.invoke('financeiro-api',{body:{action,...payload}});if(error){
  const status=error.context?.status;
  let detail=data?.error;
  if(!detail&&error.context?.clone){
    try{const body=await error.context.clone().json();detail=body?.error||body?.message;}catch(_){}
  }
  let message='Não foi possível concluir a operação. Aguarde alguns instantes e tente novamente.';
  if(status===429)message='Muitas solicitações em pouco tempo. Aguarde alguns segundos antes de tentar novamente.';
  else if(status===401||status===403)message='Sua sessão expirou ou você não tem permissão. Entre novamente e tente outra vez.';
  else if(status===409)message='Esta informação já foi cadastrada ou foi alterada. Atualize a página antes de tentar novamente.';
  else if(typeof detail==='string'&&detail.trim()&&!/edge function|non-2xx|postgres|sql|stack|exception|duplicate key|constraint|internal server|pgrst/i.test(detail))message=detail;
  throw new Error(message);
}
if(data?.error)throw new Error(typeof data.error==='string'&&!/edge function|non-2xx|postgres|sql|stack|exception|duplicate key|constraint|internal server|pgrst/i.test(data.error)?data.error:'Não foi possível concluir a operação. Tente novamente em instantes.');if((action.startsWith('sales.')&&action!=='sales.list')||action.startsWith('invoices.')||action==='payments.markPayout'){salesLoaded=false;homeData=null}if(action.startsWith('catalog.')&&!action.endsWith('.list')){const type=payload.type||$('#catalogType')?.value;if(type)catalogLoaded[type]=false}if(action.startsWith('admins.')&&!action.endsWith('.list'))adminCache.loaded=false;return data}
function showMainMenu(){showTab('home')}
function showTab(t){document.querySelectorAll('[id^=tab-]').forEach(x=>x.classList.add('hidden'));$('#tab-'+t).classList.remove('hidden');const activeTab=t==='new'?'sales':t;document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x.dataset.tab===activeTab));$('#backButton').classList.add('hidden');$('#pageTitle').textContent=({home:'Painel financeiro',sales:'Vendas',new:'Cadastro de venda',invoices:'Notas',payments:'Pagamentos',advances:'Adiantamentos',settings:'Configurações'})[t]||'Kerber Financeiro';$('#pageSubtitle').textContent=({home:'Visão consolidada das quatro imobiliárias',sales:'Consulte e gerencie as vendas cadastradas',new:'Informe os dados da nova venda',invoices:'Controle e acompanhamento das notas fiscais',payments:'Controle de pagamentos',advances:'Controle de adiantamentos',settings:''})[t]||'';if(t==='sales')loadSales(false);if(t==='invoices')loadInvoiceControl(false);if(t==='payments')loadPayments(true);if(t==='advances')loadAdvances();if(t==='home')loadHome(false);if(t==='settings'){document.querySelectorAll('.settings-section').forEach(x=>x.classList.add('hidden'));$('.settings-home').classList.remove('hidden');loadSettings(false)}}
async function boot(){try{const {data}=await supabaseClient.auth.getSession();if(data.session){const s=await api('session');await enterApplication(s.administrator.name)}}catch(e){console.error(e);await supabaseClient.auth.signOut()}}
function showAppLoading(message='Preparando seu painel financeiro...',done=0,total=11,error=false){const overlay=$('#appLoading');if(!overlay)return;overlay.classList.remove('hidden');if(!error)$('#appLoadingRetry').classList.add('hidden');$('#appLoadingMessage').textContent=message;$('#appLoadingCount').textContent=error?'':done+' de '+total+' etapas concluídas';$('#appLoadingBar').style.width=(error?100:Math.round(done/total*100))+'%';$('#appLoadingError').classList.toggle('hidden',!error)}
function hideAppLoading(){$('#appLoading')?.classList.add('hidden')}
async function enterApplication(adminName){$('#login').classList.add('hidden');$('#app').classList.remove('hidden');$('#userbar').classList.remove('hidden');$('#adminName').textContent=adminName;showAppLoading();try{await preloadApplicationData();showMainMenu();await Promise.all([loadHome(false),loadSales(false),loadInvoiceControl(false),loadCatalog(false),loadAdmins(false),loadAudit(false),loadPayments(false),loadAdvances()]);hideAppLoading()}catch(error){console.error(error);showAppLoading('Não foi possível carregar todos os dados. Verifique sua conexão e tente novamente.',0,11,true);$('#appLoadingRetry').classList.remove('hidden');$('#appLoadingRetry').onclick=()=>enterApplication(adminName)}}
async function preloadApplicationData(){const tasks=[['Cadastros e imobiliárias',async()=>{lookups=await api('lookups');lookupsLoaded=true;renderLookups()}],['Configurações',async()=>{const r=await api('settings.get');settingsCache=r.settings||{};settingsLoaded=true;renderSettingsData()}],['Vendas e notas fiscais',async()=>{sales=await api('sales.list');salesLoaded=true}],['Pagamentos',async()=>{paymentCache=(await api('payments.list')).payments||[]}],['Adiantamentos e saldos',async()=>{advanceData=await api('advances.list')}],...['brokerages','brokers','builders','developments','invoice_categories'].map(type=>['Cadastro: '+type,async()=>{catalogCache[type]=await api('catalog.list',{type});catalogLoaded[type]=true}]),['Administradores',async()=>{adminCache.data=await api('admins.list');adminCache.loaded=true}],['Auditoria',async()=>{auditCache.data=await api('audit.list');auditCache.loaded=true}]];let done=0;await Promise.all(tasks.map(async([label,run])=>{await run();done++;showAppLoading('Carregando '+label+'...',done,tasks.length)}));showAppLoading('Organizando as telas...',tasks.length,tasks.length)}

async function logout(){await supabaseClient.auth.signOut();location.reload()}
function renderLookups(){$('#brokerage').innerHTML=lookups.brokerages.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');$('#builder').innerHTML='<option value="">Selecione</option>'+lookups.builders.map(x=>'<option value="'+x.id+'" data-rate="'+(x.default_commission_rate??'')+'">'+esc(x.name)+'</option>').join('');fillBrokers()}
async function loadLookups(force=true){if(force||!lookupsLoaded){lookups=await api('lookups');lookupsLoaded=true}renderLookups()}
function fillBrokers(){const id=Number($('#brokerage').value);const options=lookups.brokers.filter(x=>Number(x.brokerage_id)===id).map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');$('#broker').innerHTML='<option value="">Selecione</option>'+options;const agency=$('#agencyBroker');const selected=agency.value;agency.innerHTML='<option value="">Sem agenciador</option>'+lookups.brokers.map(x=>'<option value="'+x.id+'">'+esc(x.name)+'</option>').join('');if(selected&&lookups.brokers.some(x=>String(x.id)===selected))agency.value=selected;renderAgencyPicker()}
function toggleAgencyPicker(){const panel=$('#agencyPicker'),button=$('#agencyPickerToggle');const opening=panel.classList.contains('hidden');panel.classList.toggle('hidden',!opening);button.setAttribute('aria-expanded',String(opening));if(opening)renderAgencyPicker()}
function renderAgencyPicker(selectedBrokerageId=null){const panel=$('#agencyPicker');if(!panel)return;const chosen=$('#agencyBroker').value;const selectedBroker=lookups.brokers.find(x=>String(x.id)===String(chosen));const activeBrokerage=selectedBrokerageId??(selectedBroker?selectedBroker.brokerage_id:null);$('#agencyPickerSelection').textContent=selectedBroker?selectedBroker.name:'Sem agenciador';$('#agencyBrokerageOptions').innerHTML='<button type="button" class="agency-option agency-none" onclick="chooseAgencyBroker(null)">Sem agenciador</button>'+lookups.brokerages.map(x=>'<button type="button" class="agency-option '+(String(activeBrokerage)===String(x.id)?'active':'')+'" onclick="renderAgencyPicker('+Number(x.id)+')">'+esc(x.name)+'<span>›</span></button>').join('');const list=$('#agencyBrokerOptions');if(activeBrokerage){const brokers=lookups.brokers.filter(x=>Number(x.brokerage_id)===Number(activeBrokerage));$('#agencyBrokerList').innerHTML=brokers.length?brokers.map(x=>'<button type="button" class="agency-option '+(String(chosen)===String(x.id)?'active':'')+'" onclick="chooseAgencyBroker('+Number(x.id)+')">'+esc(x.name)+(String(chosen)===String(x.id)?' ✓':'')+'</button>').join(''):'<p class="muted">Nenhum corretor cadastrado nesta imobiliária.</p>';list.classList.remove('hidden')}else{list.classList.add('hidden');$('#agencyBrokerList').innerHTML=''}}
function chooseAgencyBroker(id){$('#agencyBroker').value=id==null?'':String(id);$('#agencyPickerSelection').textContent=id==null?'Sem agenciador':(lookups.brokers.find(x=>Number(x.id)===Number(id))?.name||'Sem agenciador');$('#agencyPicker').classList.add('hidden');$('#agencyPickerToggle').setAttribute('aria-expanded','false');renderAgencyPicker()}


function editSale(id){const s=sales.find(x=>Number(x.id)===Number(id));if(!s)return;if(saleEditMode){saleEditMode=false;$('#toggleSaleEdit').textContent='Editar';$('#salesTable').classList.remove('editing-sales')}const f=$('#saleForm');f.dataset.editId=String(s.id);
f.elements.signatureDate.value=String(s.signature_date).slice(0,10);f.elements.brokerageId.value=String(s.brokerage_id);fillBrokers();f.elements.brokerId.value=s.broker_id?String(s.broker_id):'';f.elements.agencyBrokerId.value=s.agency_broker_id?String(s.agency_broker_id):'';renderAgencyPicker();
f.elements.clientName.value=s.client_name||'';f.elements.builderId.value=s.builder_id?String(s.builder_id):'';f.elements.development.value=s.development||'';
f.elements.gvv.value=s.gvv??'';f.elements.commissionRate.value=s.commission_rate??'';formatSaleField(f.elements.gvv);formatSaleField(f.elements.commissionRate);f.elements.grossCommissionOverride.value=s.gross_commission_override??'';f.elements.expectedTaxRate.value=s.expected_tax_rate??0;
$('#saleFormTitle').textContent='Editar venda';$('#saleSubmitButton').textContent='Salvar alterações';$('#cancelSaleEdit').classList.remove('hidden');$('#saleMessage').textContent='Editando venda #'+s.id;showTab('new')}
function cancelSaleEdit(){const f=$('#saleForm');f.reset();delete f.dataset.editId;$('#saleFormTitle').textContent='Cadastro de venda';$('#saleSubmitButton').textContent='Salvar venda';$('#cancelSaleEdit').classList.add('hidden');$('#saleMessage').textContent='';saleEditMode=false;$('#toggleSaleEdit').textContent='Editar';$('#salesTable').classList.remove('editing-sales');showTab('sales')}

const invoiceStatusLabels={aguardando_pedido:'Aguardando pedido',pedido_recebido:'Pedido recebido',aguardando_pagamento:'Aguardando pagamento',aguardando_repasse:'Aguardando repasse',finalizado:'Finalizado'};
function toggleInvoiceSale(viewKey,event){
 if(event?.target.closest('button,input,select,textarea,a,label,form'))return;
 const saleView=document.querySelector('#invoice-sale-'+viewKey);
 if(!saleView)return;
 const isExpanded=!saleView.classList.contains('invoice-sale-expanded');
 if(isExpanded)expandedInvoiceSales.add(viewKey);else expandedInvoiceSales.delete(viewKey);
 saleView.classList.toggle('invoice-sale-expanded',isExpanded);
 event?.currentTarget.setAttribute('aria-expanded',String(isExpanded));
}
function handleInvoiceSaleKeydown(viewKey,event){
 if(event.target!==event.currentTarget||!['Enter',' '].includes(event.key))return;
 event.preventDefault();
 toggleInvoiceSale(viewKey,event);
}
function invoiceHasEmissionData(inv){return Boolean(inv?.date&&String(inv?.number||'').trim()&&inv?.gross!=null&&inv?.taxRate!=null)}
function invoiceNoteView(sale,slot){
 const inv=(sale.invoices||[]).find(item=>Number(item.slot)===slot);
 if(!inv){
  return '<article class="invoice-note invoice-note-empty" data-invoice-slot="'+slot+'" data-invoice-status="aguardando_pedido">'+
   '<header><div><span>Nota aguardando número</span><small>Ainda não cadastrada</small></div></header>'+
   '<button type="button" onclick="createInvoice('+sale.id+','+slot+')">Adicionar nota</button></article>';
 }
 const locked=inv.paid||(inv.status==='aguardando_pagamento'&&invoiceHasEmissionData(inv));
 const disabled=locked?'disabled':'';
 const date=inv.date?String(inv.date).slice(0,10):'';
 const grossValue=Number(inv.gross);
 const taxValue=Number(inv.taxRate??settingsCache.invoice_default_tax_rate??settingsCache.default_tax_rate??0);
 const gross=Number.isFinite(grossValue)&&inv.gross!=null?grossValue.toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'';
 const tax=Number.isFinite(taxValue)?taxValue.toLocaleString('pt-BR',{maximumFractionDigits:4})+'%':'';
 const net=inv.net==null?'—':money(inv.net);
 const statusOrder=['aguardando_pedido','pedido_recebido','aguardando_pagamento'];
 const currentIndex=statusOrder.indexOf(inv.status);
 const statusOptions=inv.paid
  ?[[inv.status,invoiceStatusLabels[inv.status]||inv.status]]
  :statusOrder.filter((_,index)=>index>=currentIndex&&index<=currentIndex+1).map(key=>[key,invoiceStatusLabels[key]]);
 return '<article class="invoice-note" id="invoice-card-'+inv.id+'" data-invoice-slot="'+slot+'" data-invoice-status="'+esc(inv.status)+'">'+
  '<header><div><span>'+(inv.number?'Nota Nº '+esc(inv.number):'Nota aguardando número')+'</span><small>'+esc(invoiceStatusLabels[inv.status]||'Aguardando pedido')+'</small></div>'+
  '</header>'+(inv.paid?'<div class="payment-invoice-meta invoice-details-meta"><span>Data da nota '+formatDate(inv.date)+'</span><span>Recebida em '+formatDate(inv.receivedAt)+'</span><span>Valor bruto '+gross+'</span><span>Imposto '+tax+'</span><strong>Líquido '+net+'</strong></div>':'')+
  '<form data-invoice-id="'+inv.id+'" onsubmit="saveInvoice(event,'+inv.id+')">'+
   '<div class="invoice-note-status"><label>Status<select name="status" data-saved-status="'+inv.status+'" '+disabled+' onchange="saveInvoiceStatus(this)">'+statusOptions.map(([key,label])=>'<option value="'+key+'" '+(inv.status===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label><div class="invoice-status-save-feedback" aria-live="polite"></div></div>'+
   '<div class="invoice-emission-fields '+(['aguardando_pagamento'].includes(inv.status)?'':'hidden')+'">'+
    '<label>Data NF<input name="date" type="date" value="'+date+'" '+disabled+'></label>'+
    '<label>Nº NF<input name="number" type="text" inputmode="numeric" pattern="[0-9]+" title="Informe apenas números" oninput="this.value=this.value.replace(/[^0-9]/g,\'\')" value="'+esc(inv.number||'')+'" '+disabled+'></label>'+
    '<label>Valor NF (R$)<input name="gross" type="text" inputmode="decimal" data-invoice-format="brl" placeholder="R$ 0,00" value="'+gross+'" '+disabled+'></label>'+
    '<label>Imposto NF (%)<input name="taxRate" type="text" inputmode="decimal" data-invoice-format="percent" placeholder="0%" value="'+tax+'" '+disabled+'></label>'+
    '<div class="invoice-net-view"><span>Valor líquido</span><strong>'+net+'</strong></div>'+
   '</div>'+
   (inv.paid
    ?'<div class="invoice-paid-actions"><p class="invoice-paid-date">Recebida em '+formatDate(inv.receivedAt)+'</p>'+
      (inv.status==='aguardando_repasse'
       ?'<button type="button" class="invoice-payment-link" onclick="openPaymentInvoice('+inv.id+')">Ir para esta nota em Pagamentos</button>'
       :'')+'</div>'
    :locked?' ':'<footer class="invoice-note-actions">'+'<button type="submit" class="save-invoice-button" data-save-invoice '+(inv.status==='aguardando_pagamento'?'':'hidden')+'>Salvar Nota</button>'+(slot===2?'<button type="button" class="invoice-delete-button" onclick="deleteInvoice('+inv.id+','+slot+')">Excluir nota</button>':'')+'</footer>')+
  '</form>'+
  (!inv.paid&&inv.status==='aguardando_pagamento'&&inv.date&&inv.number&&inv.gross!=null&&inv.taxRate!=null
   ?'<form class="invoice-payment-confirmation" onsubmit="markInvoicePaid(event,'+inv.id+')"><label>Data de recebimento<input name="receivedAt" type="date"></label><button type="submit" class="confirm-payment-button">Confirmar recebimento</button></form>'
   :'')+
 '</article>';
}
function renderInvoiceSale(sale,slots,viewKey,expanded){
 return '<section class="invoice-sale-view'+(expanded?' invoice-sale-expanded':'')+'" id="invoice-sale-'+viewKey+'" data-sale-id="'+sale.id+'" role="region" aria-label="Notas fiscais de '+esc(sale.client_name)+'">'+
  '<header class="invoice-sale-header" role="button" tabindex="0" aria-expanded="'+expanded+'" onclick="toggleInvoiceSale(\''+viewKey+'\',event)" onkeydown="handleInvoiceSaleKeydown(\''+viewKey+'\',event)">'+
   '<div class="invoice-sale-details"><h2>'+esc(sale.client_name)+'</h2><p>'+esc(sale.brokerage_name)+' · '+esc(sale.broker_name||'Corretor não informado')+' · '+esc(sale.builder_name||'Construtora não informada')+' · '+esc(sale.development)+'</p></div>'+
   '<div class="invoice-sale-actions"><span>'+(sale.invoices||[]).length+'/2 notas cadastradas</span></div>'+
  '</header>'+
  '<div class="invoice-notes-grid">'+
   slots.map(slot=>'<div class="invoice-note-slot">'+invoiceNoteView(sale,slot)+'</div>').join('')+
  '</div>'+
 '</section>';
}
function renderIssuedInvoiceItem(item){
 const sale=item.sale;
 return '<article class="invoice-issued-item" id="invoice-issued-item-'+item.id+'" data-sale-id="'+sale.id+'">'+
  '<header class="invoice-issued-item-header"><h2>'+esc(sale.client_name)+'</h2><p>'+esc(sale.brokerage_name)+' · '+esc(sale.broker_name||'Corretor não informado')+' · '+esc(sale.builder_name||'Construtora não informada')+' · '+esc(sale.development)+'</p></header>'+
  invoiceNoteView(sale,Number(item.slot))+
 '</article>';
}
function showInvoiceStatusFeedback(message, isError=false){
 let toast=document.getElementById('invoice-status-feedback');
 if(!toast){toast=document.createElement('div');toast.id='invoice-status-feedback';toast.className='invoice-status-feedback';toast.setAttribute('role','status');document.body.appendChild(toast);}
 toast.textContent=message;toast.classList.toggle('error',isError);toast.classList.add('visible');
 clearTimeout(showInvoiceStatusFeedback.timer);
 showInvoiceStatusFeedback.timer=setTimeout(()=>toast.classList.remove('visible'),3500);
}
function toggleInvoiceFields(select){
 const form=select?.closest('form');
 const fields=form?.querySelector('.invoice-emission-fields');
 if(fields)fields.classList.toggle('hidden',select.value!=='aguardando_pagamento');
 const saveButton=form?.querySelector('[data-save-invoice]');
 if(saveButton)saveButton.hidden=select.value!=='aguardando_pagamento';
 const card=form?.closest('.invoice-note');
 if(card){card.dataset.invoiceStatus=select.value;const label=card.querySelector('header small');if(label)label.textContent=invoiceStatusLabels[select.value]||select.value;}
}
function setInvoiceStatusSaveFeedback(form,message,error=false){
 const feedback=form?.querySelector('.invoice-status-save-feedback');
 if(!feedback)return;
 feedback.textContent=message;
 feedback.classList.toggle('error',error);
}
function getInvoiceFormData(form){
 const values=Object.fromEntries(new FormData(form));
 for(const [name,format] of [['gross','brl'],['taxRate','percent']]){
  const field=form.elements[name];
  if(!field)continue;
  const number=parseSaleNumber(field.value);
  if(field.value.trim()&&(!Number.isFinite(number)||number<0||(format==='percent'&&number>100))){
   field.setCustomValidity(format==='percent'?'Informe um imposto entre 0 e 100%.':'Informe um valor válido em reais.');
   field.reportValidity();
   return null;
  }
  field.setCustomValidity('');
  values[name]=field.value.trim()?number:'';
 }
 return values;
}
function invoiceStatusHasRequiredData(form,status){
 if(!['aguardando_pagamento'].includes(status))return true;
 const {date,number,gross,taxRate}=Object.fromEntries(new FormData(form));
 return Boolean(date&&String(number||'').trim()&&String(gross||'').trim()&&String(taxRate||'').trim());
}
async function saveInvoiceStatus(select){
 const form=select?.closest('form');
 if(!form)return;
 const status=select.value;
 toggleInvoiceFields(select);
 
 if(status==='aguardando_pagamento'){
  setInvoiceStatusSaveFeedback(form,invoiceStatusHasRequiredData(form,status)?'Confira os dados e clique em Salvar Nota.':'Preencha data, número, valor e imposto e clique em Salvar Nota.');
  return;
 }
 if(!invoiceStatusHasRequiredData(form,status)){
  setInvoiceStatusSaveFeedback(form,'Preencha os dados obrigatórios para salvar este status.');
  return;
 }
 await persistInvoiceStatus(form,select,status);
}
async function persistInvoiceStatus(form,select,status){
 const id=Number(form.dataset.invoiceId);
 if(!id||invoicePending.has(id))return;
 const values=getInvoiceFormData(form);
 if(!values)return;
 values.status=status;
 const saleId=sales.find(s=>(s.invoices||[]).some(i=>Number(i.id)===id))?.id;
 invoicePending.add(id);
 const controls=[...form.querySelectorAll('input,select,button')];
 controls.forEach(control=>{
  control.dataset.statusSaveWasDisabled=String(control.disabled);
  control.disabled=true;
 });
 setInvoiceStatusSaveFeedback(form,'Salvando status…');
 try{
  await api('invoices.update',{invoiceId:id,invoice:values});
  if(saleId)invoiceFocus={saleId,invoiceId:id};
  await refreshInvoiceViews(saleId);
 }catch(error){
  select.value=select.dataset.savedStatus;
  
  toggleInvoiceFields(select);
  setInvoiceStatusSaveFeedback(form,error.message,true);
 }finally{
  invoicePending.delete(id);
  controls.forEach(control=>{
   if(control.isConnected){
    control.disabled=control.dataset.statusSaveWasDisabled==='true';
    delete control.dataset.statusSaveWasDisabled;
   }
  });
 }
}
const invoiceCreating = new Set();
async function createInvoice(saleId,slot){
 const key=saleId+':'+slot;
 if(invoiceCreating.has(key))return;
 invoiceCreating.add(key);
 const button=document.activeElement;
 if(button instanceof HTMLButtonElement)button.disabled=true;
 showInvoiceStatusFeedback('Adicionando nota...');
 try{
  await api('invoices.create',{saleId,slot});
  invoiceFocus={saleId};
  showInvoiceStatusFeedback('Nota adicionada com sucesso.');
  await Promise.all([loadInvoiceControl(),loadSales()]);
 }catch(e){
  showInvoiceStatusFeedback('Não foi possível adicionar a nota.');
  alert(e.message);
 }finally{
  invoiceCreating.delete(key);
  if(button instanceof HTMLButtonElement)button.disabled=false;
 }
}

const invoicePending = new Set();
function invoiceActionBusy(id,busy,label){
 const card=document.getElementById('invoice-card-'+id)||document.getElementById('invoice-issued-item-'+id);
 if(!card)return;
 card.querySelectorAll('button').forEach(b=>{
   if(busy){b.dataset.wasDisabled=String(b.disabled);b.disabled=true;}
   else if(b.dataset.wasDisabled!==undefined){b.disabled=b.dataset.wasDisabled==='true';delete b.dataset.wasDisabled;}
 });
 let msg=card.querySelector('.invoice-action-feedback');
 if(busy){if(!msg){msg=document.createElement('p');msg.className='invoice-action-feedback muted';msg.setAttribute('role','status');card.appendChild(msg)}msg.textContent=label;}
 else if(msg)msg.remove();
}
async function refreshInvoiceViews(saleId){
 // Uma única consulta atualiza o cache compartilhado; as telas seguintes reutilizam os dados.
 await loadInvoiceControl(true);
 await Promise.all([loadSales(false),loadHome(false),loadPayments(true)]);
}
async function saveInvoice(event,id){
 event.preventDefault();if(invoicePending.has(id))return;
 const form=event.currentTarget;
 const submitButton=form.querySelector('[data-save-invoice]');
 const status=form.elements.status?.value;
 if(status==='aguardando_pagamento'&&!invoiceStatusHasRequiredData(form,status)){
  setInvoiceStatusSaveFeedback(form,'Preencha data, número, valor e imposto antes de salvar a nota.',true);
  return;
 }
 const f=getInvoiceFormData(form);
 if(!f)return;
 if(submitButton){submitButton.disabled=true;submitButton.textContent='Salvando Nota…';}
 const saleId=sales.find(s=>(s.invoices||[]).some(i=>Number(i.id)===Number(id)))?.id;
 invoicePending.add(id);invoiceActionBusy(id,true,'Salvando nota…');
 try{
   await api('invoices.update',{invoiceId:id,invoice:f});
   if(saleId)invoiceFocus={saleId,invoiceId:id};
   await refreshInvoiceViews(saleId);
   showInvoiceStatusFeedback('Nota salva com sucesso.');
 }catch(e){showInvoiceStatusFeedback(e.message,true)}
 finally{invoicePending.delete(id);invoiceActionBusy(id,false);if(submitButton?.isConnected){submitButton.disabled=false;submitButton.textContent='Salvar Nota'}}
}
async function deleteInvoice(id,slot){
 if(invoicePending.has(id)||!confirm('Excluir permanentemente esta nota? Esta ação não poderá ser desfeita.'))return;
 const saleId=sales.find(s=>(s.invoices||[]).some(i=>Number(i.id)===Number(id)))?.id;
 invoicePending.add(id);invoiceActionBusy(id,true,'Excluindo nota…');
 try{
   await api('invoices.delete',{invoiceId:id});
   if(saleId)invoiceFocus={saleId};
   await refreshInvoiceViews(saleId);
 }catch(e){alert(e.message)}
 finally{invoicePending.delete(id);invoiceActionBusy(id,false)}
}
async function markInvoicePaid(event,id){
 event.preventDefault();if(invoicePending.has(id))return;
 const form=event.currentTarget,input=form.elements.receivedAt,button=form.querySelector('button[type="submit"]');
 const values=Object.fromEntries(new FormData(form));
 if(!values.receivedAt){const now=new Date();values.receivedAt=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');input.value=values.receivedAt}
 if(!confirm('Confirmar que esta nota foi recebida e marcar como paga?'))return;
 const saleId=sales.find(s=>(s.invoices||[]).some(item=>Number(item.id)===Number(id)))?.id;
 invoicePending.add(id);if(button){button.disabled=true;button.textContent='Confirmando recebimento…'}
 try{
  await api('invoices.markPaid',{invoiceId:id,receivedAt:values.receivedAt});
  if(saleId)invoiceFocus={saleId,invoiceId:id};
  await refreshInvoiceViews(saleId);
  showInvoiceStatusFeedback('Recebimento confirmado com sucesso.');
 }catch(error){showInvoiceStatusFeedback(error.message,true)}
 finally{invoicePending.delete(id);if(button?.isConnected){button.disabled=false;button.textContent='Confirmar recebimento'}}
}
const payoutRecipients=[
 {key:'broker',label:'Corretor',paidField:'broker_paid_at',amountField:'broker_payout_amount'},
 {key:'agency',label:'Agenciador',paidField:'agency_paid_at',amountField:'agency_payout_amount'},
 {key:'manager',label:'Gerente',paidField:'manager_paid_at',amountField:'manager_payout_amount'},
 {key:'director',label:'Diretor',paidField:'director_paid_at',amountField:'director_payout_amount'}
];
let paymentFocusInvoice=null;
function openPaymentInvoice(invoiceId){paymentFocusInvoice=Number(invoiceId);showTab('payments')}
function updatePayoutAmount(input){
 const row=input.closest('.payment-payout-row');
 const net=Number(row.dataset.net),rate=Number(input.value);
 if(row.querySelector('.custom-advance'))updateAdvancePayoutAction(input);
 row.querySelector('.payment-payout-amount').textContent=input.value!==''&&Number.isFinite(rate)&&rate>=0&&rate<=100?money(net*rate/100):'—';
}
function togglePaymentInvoice(invoiceId,event){
 if(event?.target.closest('button,input,select,textarea,a,label,form'))return;
 const key=String(invoiceId);
 const card=document.getElementById('payment-invoice-'+key);
 if(!card)return;
 const expanded=!card.classList.contains('payment-invoice-expanded');
 if(expanded)expandedPaymentInvoices.add(key);else expandedPaymentInvoices.delete(key);
 card.classList.toggle('payment-invoice-expanded',expanded);
 event?.currentTarget.setAttribute('aria-expanded',String(expanded));
}
function handlePaymentInvoiceKeydown(invoiceId,event){
 if(event.target!==event.currentTarget||!['Enter',' '].includes(event.key))return;
 event.preventDefault();
 togglePaymentInvoice(invoiceId,event);
}
function renderPayoutRow(payment,recipient){
 const draft=payment.payoutDrafts?.[recipient.key];
 const rate=draft?.rate??payment[recipient.key+'PayoutRate'], paidAt=payment[recipient.paidField], amount=payment[recipient.amountField];
 const person=advancePersonFor(payment,recipient.key);
 const outstanding=person?advanceData.advances.filter(a=>Number(a.person_id)===Number(person.id)&&Number(a.balance)>0):[];
 const balance=outstanding.reduce((n,a)=>n+Number(a.balance),0);
 const gross=Math.round(Number(payment.net_amount)*Number(rate))/100;
 const deduction=draft?.applied?Number(draft.deductionAmount):Math.min(balance,gross);
 const linkedDeductions=person?(advanceData.advances||[]).filter(a=>Number(a.person_id)===Number(person.id)&&(a.deductions||[]).some(d=>Number(d.invoice_id)===Number(payment.invoice_id))):[];
 const deductionDates=[]; for(const a of linkedDeductions)for(const d of (a.deductions||[])){if(Number(d.invoice_id)===Number(payment.invoice_id)){const date=formatDate(d.date);if(!deductionDates.includes(date))deductionDates.push(date);}}
 // Only the advances associated with this invoice determine its discount status.
 const noteHasOpenAdvance=person&&(advanceData.advances||[]).some(a=>Number(a.person_id)===Number(person.id)&&Number(a.invoice_id)===Number(payment.invoice_id)&&Number(a.balance)>0.009);
 const fullyDeducted=!!paidAt&&linkedDeductions.length>0&&Number(amount)===0;
 const paidReceipt=fullyDeducted?'<div class="payment-payout-receipt"><span class="payment-payout-done">Descontado em '+deductionDates.join(' e ')+'</span>'+linkedDeductions.map(a=>'<button type="button" class="secondary" onclick="openAdvanceReceipt('+Number(a.id)+')">Ver comprovante</button>').join('')+'</div>':'<div class="payment-payout-receipt"><span class="payment-payout-done">Pago em '+formatDate(paidAt)+'</span>'+receiptField('payment',Number(payment.invoice_id),recipient.key)+'</div>';
 const name=((recipient.key==='manager'&&payment.manager_name)?esc(payment.manager_name):(recipient.key==='director'&&payment.director_name)?esc(payment.director_name):recipient.label)+((recipient.key==='broker'&&payment.broker_name)?' · '+esc(payment.broker_name):(recipient.key==='agency'&&payment.agency_broker_name?' · '+esc(payment.agency_broker_name):''));
 return '<div class="payment-payout-row payment-recipient-'+esc(recipient.key)+(paidAt?' is-paid':' is-pending')+'" data-net="'+Number(payment.net_amount)+'" data-advance-balance="'+balance+'">'+
 '<div class="payment-payout-recipient"><strong>'+name+'</strong><span class="payment-payout-amount">'+money(paidAt&&amount!=null?amount:gross)+'</span>'+
 (!paidAt&&balance&&!draft?.applied?'<span class="advance-balance">Adiantamento pendente: '+money(balance)+'</span>':'')+
 '<span class="payment-payout-status">'+(paidAt?(fullyDeducted?'DESCONTADO':'PAGO'):'PENDENTE')+'</span></div>'+
 '<label>Percentual (%)<input type="number" min="0" max="100" step=".0001" class="payout-rate" required value="'+Number(rate)+'" '+(paidAt||draft?.applied?'disabled':'')+' oninput="this.dataset.edited='true';updatePayoutAmount(this)" onchange="savePayoutDraft(this)"></label>'+
 (paidAt?paidReceipt:
 '<div class="payment-payout-actions">'+
 (draft?.applied?'<div class="applied-advance" tabindex="0"><button type="button" class="defer-payout" disabled>DESCONTADO</button><button type="button" class="cancel-advance" onclick="cancelAppliedAdvance(this)">Cancelar</button></div><div class="advance-warning"><span class="payout-payable">Pagar: '+money(gross-deduction)+'</span><span class="advance-remaining">Adiantamento restante: '+money(balance)+'</span></div>':
 outstanding.length?'<label class="advance-custom-field">Desconto (R$)<input class="custom-advance" type="text" inputmode="numeric" data-max="'+Math.min(balance,gross)+'" value="'+money(deduction)+'" oninput="formatAdvanceDiscount(this)"></label>'+
 '<div class="advance-warning" hidden><span class="payout-payable"></span><span class="advance-remaining"></span></div>'+
 '<button type="button" class="defer-payout" onclick="deferAdvancePayout(this)">Descontar adiantamento</button>':'')+
 '<button type="button" class="confirm-payout" data-invoice="'+Number(payment.invoice_id)+'" data-recipient="'+esc(recipient.key)+'" onclick="markPaymentPayout(Number(this.dataset.invoice),this.dataset.recipient,this)">Pagar</button></div>')+'</div>';
}
let receiptCache={};
async function loadReceipts(){receiptCache=(await api('receipts.list')).receipts||{}}
function receiptField(kind,id,recipient=''){const key='receipt:'+kind+':'+id+(kind==='payment'?':'+recipient:'');const saved=receiptCache[key];return '<span class="receipt-field">'+(saved?'<button type="button" class="secondary" onclick="openReceipt(\''+kind+'\','+id+',\''+recipient+'\')">Ver comprovante</button>':'')+'<label class="receipt-upload">'+(saved?'Substituir comprovante':'Enviar comprovante')+'<input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onchange="uploadReceipt(this,\''+kind+'\','+id+',\''+recipient+'\')"></label></span>'}
async function uploadReceipt(input,kind,id,recipient){
 const file=input.files[0];if(!file)return;
 const key='receipt:'+kind+':'+id+(kind==='payment'?':'+recipient:'');
 const replacing=!!receiptCache[key];
 if(file.size>5242880){showInvoiceStatusFeedback('O arquivo deve ter até 5 MB.',true);input.value='';return}
 input.disabled=true;
 showInvoiceStatusFeedback(replacing?'Substituindo comprovante…':'Enviando comprovante…');
 try{
  const data=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result).split(',')[1]);r.onerror=reject;r.readAsDataURL(file)});
  await api('receipts.upload',{kind,id,recipient,name:file.name,mime:file.type,data});
  showInvoiceStatusFeedback(replacing?'Comprovante substituído com sucesso.':'Comprovante enviado com sucesso.');
  await loadReceipts();if(kind==='payment')await loadPayments(false);else renderAdvanceHistory();
 }catch(e){showInvoiceStatusFeedback(e.message||'Não foi possível enviar o comprovante. Tente novamente.',true)}
 finally{input.disabled=false;input.value=''}
}
async function openReceipt(kind,id,recipient){const tab=window.open('about:blank','_blank');try{const {url}=await api('receipts.open',{kind,id,recipient});if(tab)tab.location.href=url;else window.location.href=url}catch(e){if(tab)tab.close();alert(e.message)}}
let paymentCache=null;
async function loadPayments(force=true){
 const list=$('#paymentsList');
 try{
  if(force||!paymentCache){
   if(!paymentCache)list.innerHTML='<p class="muted">Carregando pagamentos...</p>';
   const [result]=await Promise.all([api('payments.list'),salesLoaded?Promise.resolve():api('sales.list').then(data=>{sales=data;salesLoaded=true})]);
   paymentCache=result.payments||[];
   advanceData=await api('advances.list');
   await loadReceipts();
  }
  multiRender('payment');
  const search=normalizeFilterSearch($('#paymentSearch')?.value||''),from=$('#paymentDateFrom')?.value||'',to=$('#paymentDateTo')?.value||'';
  const payments=paymentCache.filter(p=>{
   const sale=sales.find(s=>Number(s.id)===Number(p.sale_id));if(!sale)return false;
   const date=String(sale.signature_date||'').slice(0,10);
   return multiMatches('paymentBrokerage',sale.brokerage_id)&&multiMatches('paymentBuilder',sale.builder_id)&&multiMatches('paymentBroker',sale.broker_id)&&(!from||date>=from)&&(!to||date<=to)&&(!search||normalizeFilterSearch(p.client_name||'').includes(search)||String(p.invoice_number||'').includes(search));
  });
  const applicablePaymentRecipients=payment=>payoutRecipients.filter(recipient=>recipient.key==='agency'?payment.agency_broker_id!=null:recipient.key!=='broker'||payment.broker_name);
  const awaitingPayoutCount=payments.reduce((total,payment)=>total+applicablePaymentRecipients(payment).filter(recipient=>!payment[recipient.paidField]).length,0);
  const finalizedCount=payments.reduce((total,payment)=>total+applicablePaymentRecipients(payment).filter(recipient=>Boolean(payment[recipient.paidField])).length,0);
  $('#paymentSummary').innerHTML='<div class="card payment-summary-status payment-summary-awaiting"><small>Aguardando repasse</small><b>'+awaitingPayoutCount+'</b></div><div class="card payment-summary-status payment-summary-finalized"><small>Finalizados</small><b>'+finalizedCount+'</b></div>';
  if(paymentFocusInvoice!==null)expandedPaymentInvoices.add(String(paymentFocusInvoice));
  const paymentMarkup=payments.length?payments.map(payment=>{
   const key=String(Number(payment.invoice_id)),expanded=expandedPaymentInvoices.has(key);
   const applicableRecipients=payoutRecipients.filter(recipient=>recipient.key==='agency'?payment.agency_broker_id!=null:recipient.key!=='broker'||payment.broker_name);
   const allRecipientsPaid=applicableRecipients.length>0&&applicableRecipients.every(recipient=>Boolean(payment[recipient.paidField]));
   const paymentStatus=allRecipientsPaid?'is-finalized':'is-pending';
   return '<article class="payment-invoice-card '+paymentStatus+(expanded?' payment-invoice-expanded':'')+'" id="payment-invoice-'+key+'">'+
    '<header class="payment-invoice-header" role="button" tabindex="0" aria-expanded="'+expanded+'" onclick="togglePaymentInvoice(\''+key+'\',event)" onkeydown="handlePaymentInvoiceKeydown(\''+key+'\',event)">'+
     '<div class="payment-invoice-heading-main"><h2>'+esc(payment.client_name)+'</h2><p>'+esc(payment.brokerage_name)+' · '+esc(payment.broker_name||'Corretor não informado')+' · '+esc(payment.builder_name||'Construtora não informada')+' · '+esc(payment.development)+'</p></div><span class="payment-invoice-status '+paymentStatus+'">'+(allRecipientsPaid?'FINALIZADA':'PENDENTE')+'</span><div class="payment-invoice-heading-meta"><strong>Nota Nº '+esc(payment.invoice_number||'—')+'</strong><span>Líquido '+money(payment.net_amount)+'</span></div>'+
    '</header>'+
    '<div class="payment-invoice-details">'+
     '<div class="payment-invoice-meta"><span>Data da nota '+formatDate(payment.invoice_date)+'</span><span>Recebida em '+formatDate(payment.received_at)+'</span><span>Valor bruto '+money(payment.gross_amount)+'</span><span>Imposto '+Number(payment.tax_rate).toLocaleString('pt-BR',{maximumFractionDigits:4})+'%</span><strong>Líquido '+money(payment.net_amount)+'</strong></div>'+
     '<div class="payment-payout-list">'+applicableRecipients.map(recipient=>renderPayoutRow(payment,recipient)).join('')+'</div>'+
    '</div>'+
   '</article>';
  }).join(''):'<p class="invoice-empty muted">Ainda não há notas recebidas.</p>';
  reconcilePaymentList(list,paymentMarkup);
  if(paymentFocusInvoice!==null){
   const target=document.getElementById('payment-invoice-'+paymentFocusInvoice);
   if(target){target.scrollIntoView({behavior:'smooth',block:'center'});target.classList.add('invoice-focus-highlight')}
   paymentFocusInvoice=null;
  }
 }catch(error){if(!paymentCache)list.textContent=error.message;else console.warn('Não foi possível atualizar pagamentos',error)}
}

const paymentRenderSnapshots=new WeakMap();
function reconcilePaymentList(list,markup){
 const template=document.createElement('template');template.innerHTML=markup;
 const incoming=[...template.content.children];
 const existing=new Map([...list.children].filter(el=>el.id).map(el=>[el.id,el]));
 const keep=new Set();
 for(const next of incoming){
  if(!next.id){list.replaceChildren(next);return}
  let current=existing.get(next.id);
  if(!current){current=next;paymentRenderSnapshots.set(current,current.outerHTML)}
  else {
   const nextHTML=next.outerHTML;
   if(paymentRenderSnapshots.get(current)!==nextHTML){
    const expanded=current.classList.contains('payment-invoice-expanded');
    current.className=next.className;current.classList.toggle('payment-invoice-expanded',expanded);
    for(const selector of ['.payment-invoice-header','.payment-invoice-meta']){
     const oldPart=current.querySelector(selector),newPart=next.querySelector(selector);
     if(oldPart&&newPart){
      if(selector==='.payment-invoice-header')newPart.setAttribute('aria-expanded',String(expanded));
      if(oldPart.outerHTML!==newPart.outerHTML)oldPart.replaceWith(newPart);
     }
    }
    const oldList=current.querySelector('.payment-payout-list'),newList=next.querySelector('.payment-payout-list');
    let deferred=false;
    if(oldList&&newList){
     const keyOf=row=>[...row.classList].find(c=>c.startsWith('payment-recipient-'));
     const byKey=new Map([...oldList.children].map(row=>[keyOf(row),row]));
     const wanted=new Set();
     for(const newRow of [...newList.children]){
      const oldRow=byKey.get(keyOf(newRow));
      if(oldRow){
       const snapshot=paymentRenderSnapshots.get(oldRow)||oldRow.outerHTML;
       if(snapshot!==newRow.outerHTML){
        if(oldRow.contains(document.activeElement)&&document.activeElement.matches('input,select,textarea')||oldRow.querySelector('[data-edited="true"]')){wanted.add(oldRow);deferred=true}
        else{oldRow.replaceWith(newRow);paymentRenderSnapshots.set(newRow,newRow.outerHTML);wanted.add(newRow)}
       }else wanted.add(oldRow);
      }else{oldList.appendChild(newRow);paymentRenderSnapshots.set(newRow,newRow.outerHTML);wanted.add(newRow)}
     }
     for(const row of [...oldList.children])if(!wanted.has(row))row.remove();
    }
    if(!deferred)paymentRenderSnapshots.set(current,nextHTML);
   }
  }
  keep.add(current);
  const index=keep.size-1;
  if(list.children[index]!==current)list.insertBefore(current,list.children[index]||null);
 }
 for(const child of [...list.children])if(!keep.has(child))child.remove();
}
const payoutPending=new Set();
function updateAdvancePayoutAction(input){
 const row=input.closest('.payment-payout-row');
 const field=row.querySelector('.custom-advance');
 const rateInput=row.querySelector('.payout-rate');
 const rate=Number(rateInput.value);
 const personBalance=Number(row.dataset.advanceBalance||0);
 const gross=Math.max(0,Math.round(Number(row.dataset.net)*rate)/100);
 const limit=Math.max(0,Math.min(personBalance,gross));
 if(field){
  field.dataset.max=String(limit);
  // Nunca reescrever o valor durante a digitação do desconto.
  if(input===rateInput&&!field.dataset.edited)field.value=money(limit);
 }
 const amount=advanceDiscountValue(field);
 const preview=row.querySelector('.payout-payable');
 if(preview)preview.textContent='Pagar: '+money(Math.max(0,gross-amount));
 const remaining=row.querySelector('.advance-remaining');
 if(remaining)remaining.textContent='Adiantamento restante: '+money(Math.max(0,personBalance-amount));
}
async function savePayoutDraft(){ /* Desconto aplicado somente pelo botão. */ }
async function deferAdvancePayout(button){
 const row=button.closest('.payment-payout-row'), field=row.querySelector('.custom-advance'), rate=row.querySelector('.payout-rate'), action=row.querySelector('.confirm-payout');
 if(!field||!validateAdvanceDiscount(field)||!rate.reportValidity())return;
 if(button.disabled)return;
 button.disabled=true;
 const original=button.textContent;
 button.textContent='Descontando…';
 try{
  await api('payments.applyAdvance',{invoiceId:Number(action.dataset.invoice),recipient:action.dataset.recipient,rate:Number(rate.value),deductionAmount:advanceDiscountValue(field)});
  button.textContent='Descontado';
  showInvoiceStatusFeedback('Adiantamento descontado com sucesso.');
  row.querySelectorAll('input').forEach(i=>delete i.dataset.edited);
  await loadPayments();
 }catch(error){showInvoiceStatusFeedback(error.message||'Não foi possível descontar o adiantamento.',true);button.disabled=false;button.textContent=original}
}
async function cancelAppliedAdvance(button){
 const row=button.closest('.payment-payout-row'), action=row.querySelector('.confirm-payout');
 if(!confirm('Cancelar o desconto e devolver o valor ao saldo do adiantamento?'))return;
 button.disabled=true;
 try{await api('payments.cancelAdvance',{invoiceId:Number(action.dataset.invoice),recipient:action.dataset.recipient});row.querySelectorAll('input').forEach(i=>delete i.dataset.edited);await loadPayments()}
 catch(error){alert(error.message);button.disabled=false}
}
async function markPaymentPayout(invoiceId,recipient,button){
 if(payoutPending.has(invoiceId+':'+recipient))return;
 const row=button.closest('.payment-payout-row');
 const input=row.querySelector('.payout-rate');
 const field=row.querySelector('.custom-advance');
 const applied=Boolean(field);
 if(applied&&!field.disabled&&!validateAdvanceDiscount(field))return;
 const saved=paymentCache?.find(p=>Number(p.invoice_id)===invoiceId)?.payoutDrafts?.[recipient];
 const deductionAmount=saved?.applied?Number(saved.deductionAmount):applied&&!field.disabled?advanceDiscountValue(field):0;
 input.setCustomValidity('');
 if(input.value===''){input.setCustomValidity('Informe o percentual do repasse.');input.reportValidity();return}
 const rate=Number(input.value);
 if(!Number.isFinite(rate)||rate<0||rate>100){input.setCustomValidity('Informe um percentual entre 0 e 100%.');input.reportValidity();return}
 if(!confirm((deductionAmount>0?'Descontar adiantamento e confirmar o pagamento ao ':'Confirmar o pagamento ao ')+(payoutRecipients.find(item=>item.key===recipient)?.label||recipient)+' — '+(applied?row.querySelector('.payout-payable').textContent:row.querySelector('.payment-payout-amount').textContent)+'?'))return;
 payoutPending.add(invoiceId+':'+recipient);button.disabled=true;
 try{const deferAdvanceIds=Array.from(button.closest('.payment-payout-row').querySelectorAll('.defer-advance:checked')).map(x=>Number(x.value));await api('payments.markPayout',{invoiceId,recipient,rate,deferAdvanceIds,deductionAmount});row.querySelectorAll('input').forEach(i=>delete i.dataset.edited);await loadPayments()}
 catch(error){alert(error.message);button.disabled=false}
 finally{payoutPending.delete(invoiceId+':'+recipient)}
}
async function setCefSigned(id,checked){try{await api('sales.setCefSigned',{saleId:id,cefSigned:checked});await loadSales(false)}catch(e){alert(e.message);await loadSales()}}
let saleDeleteTarget=null;
function openSaleDelete(id,event){if(event)event.stopPropagation();const s=sales.find(x=>Number(x.id)===Number(id));if(!s)return;saleDeleteTarget=Number(id);$('#deleteSaleInfo').textContent='Você está prestes a excluir permanentemente a venda de '+s.client_name+'. As notas fiscais, os repasses registrados e os adiantamentos/descontos vinculados também serão excluídos. Proteção temporariamente desabilitada para testes.';$('#deleteSalePassword').value='';$('#deleteSaleError').textContent='';$('#deleteSaleModal').classList.remove('hidden');$('#deleteSalePassword').focus()}
function closeSaleDelete(){saleDeleteTarget=null;$('#deleteSaleModal').classList.add('hidden');$('#deleteSalePassword').value='';$('#deleteSaleError').textContent=''}
async function confirmSaleDelete(event){event.preventDefault();if(!saleDeleteTarget)return;const password=$('#deleteSalePassword').value;const button=$('#deleteSaleConfirm');button.disabled=true;$('#deleteSaleError').textContent='Verificando senha e excluindo venda...';try{await api('sales.delete',{saleId:saleDeleteTarget,password});closeSaleDelete();saleEditMode=false;$('#toggleSaleEdit').textContent='Editar';$('#salesTable').classList.remove('editing-sales');await loadSales();alert('Venda excluída com sucesso.')}catch(e){$('#deleteSaleError').textContent=e.message}finally{button.disabled=false}}
let saleEditMode=false;function toggleSaleEditMode(){saleEditMode=!saleEditMode;$('#toggleSaleEdit').textContent=saleEditMode?'Cancelar edição':'Editar';$('#salesTable').classList.toggle('editing-sales',saleEditMode)}


async function loadSales(force=true){if(force||!salesLoaded){sales=await api('sales.list');salesLoaded=true}renderSalesBrokerageFilters();const dateFrom=$('#salesDateFrom')?.value||'';const dateTo=$('#salesDateTo')?.value||'';const visibleSales=sales.filter(item=>multiMatches('salesBrokerage',item.brokerage_id)&&(!dateFrom||String(item.signature_date||'').slice(0,10)>=dateFrom)&&(!dateTo||String(item.signature_date||'').slice(0,10)<=dateTo)&&multiMatches('salesBuilder',item.builder_id)&&multiMatches('salesBroker',item.broker_id));$('#salesTable').innerHTML='<table><thead><tr><th>Assinatura</th><th>Imobiliária</th><th>Corretor</th><th>Agenciador</th><th>Cliente</th><th>Construtora</th><th>Empreendimento</th><th>Assinado CEF?</th><th>VGV</th><th>Comissão bruta</th><th>Notas fiscais</th><th class="sale-delete-cell">Excluir</th></tr></thead><tbody>'+visibleSales.map(s=>{const gross=s.gross_commission_override??Number(s.gvv)*Number(s.commission_rate)/100;return '<tr data-sale-id="'+s.id+'"><td>'+formatDate(s.signature_date)+'</td><td>'+esc(s.brokerage_name)+'</td><td>'+esc(s.broker_name||'—')+'</td><td>'+esc(s.agency_broker_name||'—')+'</td><td>'+esc(s.client_name)+'</td><td>'+esc(s.builder_name||'—')+'</td><td>'+esc(s.development)+'</td><td>'+'<input type="checkbox" aria-label="Assinado CEF" '+(s.cef_signed?'checked':'')+' onchange="setCefSigned('+s.id+',this.checked)">'+'</td><td>'+money(s.gvv)+'</td><td>'+money(gross)+'</td><td class="sales-invoice-links">'+(((s.invoices||[]).filter(i=>i.number).length)?(s.invoices||[]).filter(i=>i.number).map(i=>'<button type="button" class="invoice-number-link" onclick="openInvoicePanel('+s.id+','+i.id+')" title="Abrir Nota Nº '+esc(i.number)+'">Nota Nº '+esc(i.number)+'</button>').join(' <span class="muted">e</span> '):'<button type="button" class="invoice-manage-link" onclick="openInvoicePanel('+s.id+')">Aguardando pedido</button>')+'</td><td class="sale-delete-cell"><button type="button" class="sale-delete-button" title="Excluir venda" aria-label="Excluir venda" onclick="openSaleDelete('+s.id+',event)">🗑</button></td></tr>'}).join('')+'</tbody></table>';$('#salesTable').querySelectorAll('tbody tr').forEach(row=>row.addEventListener('click',e=>{if(!saleEditMode||e.target.closest('input,button,details,summary,a,select'))return;editSale(Number(row.dataset.saleId))}));$('#recent').innerHTML=sales.slice(0,5).map(s=>'<p>'+esc(s.client_name)+' <span class="muted">· '+esc(s.brokerage_name)+' · '+money(s.gvv)+'</span></p>').join('')||'Nenhuma venda cadastrada.'}
let invoiceFocus=null;
let invoiceStatusFilter='all';
function selectInvoiceStatus(status){invoiceStatusFilter=invoiceStatusFilter===status?'all':status;loadInvoiceControl(false)}

function openInvoicePanel(saleId,invoiceId=null){invoiceStatusFilter='all';invoiceFocus={saleId:Number(saleId),invoiceId:invoiceId?Number(invoiceId):null};showTab('invoices')}
async function loadInvoiceControl(force=true){try{
 const focus=invoiceFocus;
 if(force||!salesLoaded){sales=await api('sales.list');salesLoaded=true}
 renderInvoiceFilters();
 const dateFrom=$('#invoiceDateFrom')?.value||'',dateTo=$('#invoiceDateTo')?.value||'';
 const search=($('#invoiceSearch')?.value||'').trim().toLocaleLowerCase('pt-BR');
 const rows=sales.filter(s=>(!search||String(s.client_name||'').toLocaleLowerCase('pt-BR').includes(search)||(s.invoices||[]).some(i=>String(i.number||'').includes(search)))&&multiMatches('invoiceBrokerage',s.brokerage_id)&&(!dateFrom||String(s.signature_date||'').slice(0,10)>=dateFrom)&&(!dateTo||String(s.signature_date||'').slice(0,10)<=dateTo)&&multiMatches('invoiceBuilder',s.builder_id)&&multiMatches('invoiceBroker',s.broker_id));
 const sortMode=$('#invoiceSortOrder')?.value||'sales';
 const dateValue=v=>v?String(v).slice(0,10):'';
 const all=rows.flatMap(s=>(s.invoices||[]).map(i=>({...i,sale:s})));
 const count=status=>all.filter(i=>i.status===status).length;
 $('#invoiceSummary').innerHTML=Object.entries(invoiceStatusLabels).map(([status,label])=>'<button type="button" class="card invoice-status-filter filter-chip invoice-status-'+status+' '+(invoiceStatusFilter===status?'active':'')+'" data-status="'+status+'"  aria-pressed="'+(invoiceStatusFilter===status)+'" onclick="selectInvoiceStatus(\''+status+'\')"><small>'+label+'</small><b>'+count(status)+'</b></button>').join('')+(invoiceStatusFilter!=='all'?'<button type="button" class="secondary" onclick="selectInvoiceStatus(\'all\')">Limpar filtro de status</button>':'');
 const list=$('#invoiceControlList');
 let visibleRows=rows.filter(s=>invoiceStatusFilter==='all'||(s.invoices||[]).some(i=>i.status===invoiceStatusFilter));
 let issuedRows=[];
 if(sortMode==='invoices'){
   issuedRows=all.filter(i=>(i.number||i.date)&&(invoiceStatusFilter==='all'||i.status===invoiceStatusFilter)).sort((a,b)=>dateValue(b.date).localeCompare(dateValue(a.date))||String(b.number||'').localeCompare(String(a.number||''),'pt-BR',{numeric:true})||Number(b.id)-Number(a.id));
 }else{
   visibleRows.sort((a,b)=>dateValue(b.signature_date).localeCompare(dateValue(a.signature_date)));
 }
 if(sortMode==='invoices'){
  list.innerHTML=issuedRows.map(item=>{
   return renderIssuedInvoiceItem(item);
  }).join('')||'<p class="invoice-empty muted">Nenhuma nota emitida encontrada para os filtros selecionados.</p>';
 }else{
  list.innerHTML=visibleRows.map(s=>{
   const viewKey='sale-'+s.id;
   const focused=focus&&Number(focus.saleId)===Number(s.id);
   if(focused)expandedInvoiceSales.add(viewKey);
   const expanded=focused||expandedInvoiceSales.has(viewKey);
   const note1=(s.invoices||[]).find(i=>Number(i.slot)===1);
   const note2=(s.invoices||[]).find(i=>Number(i.slot)===2);
   const slots=invoiceStatusFilter==='all'?[1,2]:(s.invoices||[]).filter(i=>i.status===invoiceStatusFilter).map(i=>Number(i.slot)).sort((a,b)=>a-b);
   return renderInvoiceSale(s,slots,viewKey,expanded);
  }).join('')||'<p class="invoice-empty muted">Nenhuma venda encontrada para os filtros selecionados.</p>';
 }
 setupInvoiceNumberFields($('#invoiceControlList'));
 if(focus){const target=(focus.invoiceId?document.getElementById('invoice-card-'+focus.invoiceId):null)||document.querySelector('#invoiceControlList [data-sale-id="'+focus.saleId+'"]');if(target){target.scrollIntoView({behavior:'smooth',block:'center'});target.classList.add('invoice-focus-highlight')}invoiceFocus=null}
 }catch(e){$('#invoiceControlList').textContent=e.message}}
async function loadHome(force=true){
  try{
   if(force||!salesLoaded){sales=await api('sales.list');salesLoaded=true}
   renderHomeBrokerageFilters();
   const dateFrom=$('#homeDateFrom')?.value||'',dateTo=$('#homeDateTo')?.value||'';
   const filtered=sales.filter(s=>multiMatches('homeBrokerage',s.brokerage_id)&&(!dateFrom||String(s.signature_date||'').slice(0,10)>=dateFrom)&&(!dateTo||String(s.signature_date||'').slice(0,10)<=dateTo)&&multiMatches('homeBuilder',s.builder_id)&&multiMatches('homeBroker',s.broker_id));
   const ratesResult=await api('advances.list');
   const rates=ratesResult.rates||{broker:45,manager:5,director:2.5};
   const peopleData=ratesResult.people||[];
   const brokerRate=Number(rates.broker??45),managerRate=Number(rates.manager??5),directorRate=Number(rates.director??2.5),agencyBrokerRate=50*2/3,agencyRate=50/3;
   const expectedCompanyCommission=filtered.reduce((sum,s)=>{
    const gross=Number(s.gross_commission_override??(Number(s.gvv||0)*Number(s.commission_rate||0)/100));
    const net=gross*(1-Number(s.expected_tax_rate||0)/100);
    const hasBroker=Boolean(s.broker_id),hasAgency=Boolean(s.agency_broker_id);
    const hasManager=peopleData.some(p=>p.role==='manager'&&Number(p.brokerage_id)===Number(s.brokerage_id));
    const hasDirector=peopleData.some(p=>p.role==='director');
    const payoutRate=(hasBroker?(hasAgency?50:brokerRate):0)+(hasManager?managerRate:0)+(hasDirector?directorRate:0);
    return sum+net*(1-payoutRate/100);
   },0);
   const issuedInvoices=filtered.flatMap(s=>(s.invoices||[]).filter(i=>i.status==='aguardando_pagamento'&&i.date&&i.number&&i.gross!=null&&i.taxRate!=null).map(i=>({sale:s,invoice:i,net:Number(i.net??(Number(i.gross)*(1-Number(i.taxRate)/100)))})));
   const invoiceRecovery=new Map(issuedInvoices.map(x=>[Number(x.invoice.id),0]));
   const availableShare=new Map();
   const eligible=(person,sale)=>person.role==='director'||
    (person.role==='manager'&&Number(person.brokerage_id)===Number(sale.brokerage_id))||
    (person.role==='broker'&&(Number(person.broker_id)===Number(sale.broker_id)||Number(person.broker_id)===Number(sale.agency_broker_id)));
   for(const row of issuedInvoices){
    const {sale,invoice,net}=row;
    const people=(peopleData).filter(p=>eligible(p,sale));
    let totalPayoutRate=0;
    for(const person of people){
     const rate=person.role==='manager'?managerRate:person.role==='director'?directorRate:
      (sale.agency_broker_id!=null?(Number(person.broker_id)===Number(sale.agency_broker_id)?agencyRate:agencyBrokerRate):brokerRate);
     totalPayoutRate+=rate;
     availableShare.set(Number(invoice.id)+':'+Number(person.id),Math.round((net*rate/100+Number.EPSILON)*100)/100);
    }
    row.companyBase=net-Math.round((net*totalPayoutRate/100+Number.EPSILON)*100)/100;
   }
   const advances=(ratesResult.advances||[]).filter(a=>Number(a.balance)>0).sort((a,b)=>(a.invoice_id?0:1)-(b.invoice_id?0:1)||Number(a.id)-Number(b.id));
   for(const advance of advances){
    let remaining=Math.max(0,Number(advance.balance));
    const candidates=issuedInvoices.filter(row=>
     (!advance.invoice_id||Number(row.invoice.id)===Number(advance.invoice_id))&&
     eligible((peopleData).find(p=>Number(p.id)===Number(advance.person_id))||{},row.sale)
    );
    for(const row of candidates){
     if(remaining<=0)break;
     const key=Number(row.invoice.id)+':'+Number(advance.person_id);
     const available=Number(availableShare.get(key)||0);
     const already=Number(invoiceRecovery.get(Number(row.invoice.id))||0);
     const usedForPerson=(row._recoveredByPerson?.get(Number(advance.person_id))||0);
     const personCapacity=Math.max(0,available-usedForPerson);
     const value=Math.min(remaining,personCapacity);
     if(value>0){
      row._recoveredByPerson=row._recoveredByPerson||new Map();
      row._recoveredByPerson.set(Number(advance.person_id),usedForPerson+value);
      invoiceRecovery.set(Number(row.invoice.id),already+value);
      remaining=Math.round((remaining-value+Number.EPSILON)*100)/100;
     }
    }
   }
   const pendingCommission=issuedInvoices.reduce((sum,row)=>sum+row.companyBase+Number(invoiceRecovery.get(Number(row.invoice.id))||0),0);
   const currentMonth=localDateISO().slice(0,7);
   const salesThisMonth=filtered.filter(s=>String(s.signature_date||'').slice(0,7)===currentMonth).length;
   const items=[
    ['Vendas esse mês',salesThisMonth],
    ['Comissão líquida prevista',money(expectedCompanyCommission)],
    ['Notas emitidas',issuedInvoices.length],
    ['Comissão aguardando pagamento',money(pendingCommission)]
   ];
   $('#summary').innerHTML=items.map(([a,b])=>'<div class="card"><small>'+a+'</small><b>'+b+'</b></div>').join('');
   $('#recent').innerHTML=filtered.slice(0,5).map(s=>'<p>'+esc(s.client_name)+' <span class="muted">· '+esc(s.brokerage_name)+' · '+money(s.gvv)+'</span></p>').join('')||'Nenhuma venda encontrada para os filtros selecionados.'
  }catch(e){$('#recent').textContent=e.message;console.error(e)}
}
let inactivityTimer=null, inactivityListenersBound=false;
function startSessionTimeout(){
 const reset=()=>{if(inactivityTimer)clearTimeout(inactivityTimer);const minutes=Math.max(5,Math.min(1440,Number(settingsCache.session_timeout_minutes)||60));inactivityTimer=setTimeout(async()=>{await supabaseClient.auth.signOut();alert('Sua sessão foi encerrada por inatividade. Entre novamente.');location.reload()},minutes*60000)};
 if(!inactivityListenersBound){['click','keydown','mousemove','scroll','touchstart'].forEach(ev=>document.addEventListener(ev,reset,{passive:true}));inactivityListenersBound=true}
 reset();
}
function showSettingsHome(){document.querySelectorAll('.settings-section').forEach(x=>x.classList.add('hidden'));$('.settings-home').classList.remove('hidden');$('#pageTitle').textContent='Configurações';$('#pageSubtitle').textContent='';$('#backButton').classList.add('hidden')}
function showSettingsSection(name){$('.settings-home').classList.add('hidden');document.querySelectorAll('.settings-section').forEach(x=>x.classList.add('hidden'));$('#settings-'+name).classList.remove('hidden');$('#pageTitle').textContent=({drive:'Google Drive',catalogs:'Cadastros básicos',finance:'Regras financeiras',invoices:'Notas fiscais',branding:'Personalização',reports:'Relatórios',security:'Segurança e auditoria'})[name]||'Configurações';$('#pageSubtitle').textContent='';$('#backButton').classList.remove('hidden');$('#backButton').onclick=showSettingsHome;if(name==='finance')loadPeopleSettings();if(name==='catalogs')loadCatalog(false);if(name==='security')loadAudit(false)}
function applyBranding(){const root=document.documentElement;if(settingsCache.brand_primary_color)root.style.setProperty('--gold',settingsCache.brand_primary_color);if(settingsCache.brand_secondary_color)root.style.setProperty('--bg',settingsCache.brand_secondary_color);if(settingsCache.system_name)document.title=settingsCache.system_name+' | Kerber Imóveis';}
function setFormValues(id,keys,defaults={}){const f=$('#'+id);keys.forEach(k=>{let v=settingsCache[k];if(v===undefined)v=defaults[k]??'';if(Array.isArray(v)||typeof v==='object'&&v!==null)v=JSON.stringify(v);if(typeof v==='boolean')v=String(v);if(f.elements[k])f.elements[k].value=v})}
function renderSettingsData(){setFormValues('financeSettings',['default_tax_rate','broker_payout_rate','manager_payout_rate','director_payout_rate','decimal_places','rounding_mode'],{default_tax_rate:0,broker_payout_rate:45,manager_payout_rate:5,director_payout_rate:2.5,decimal_places:2,rounding_mode:'half_up'});setFormValues('invoiceSettings',['invoice_default_tax_rate','invoice_required_fields','invoice_followup_days','invoice_notifications','invoice_categories_notes'],{invoice_default_tax_rate:settingsCache.default_tax_rate??0,invoice_required_fields:'Data NF, Número NF, Valor NF, Imposto NF',invoice_followup_days:7,invoice_notifications:false});setFormValues('brandingSettings',['system_name','logo_url','brand_primary_color','brand_secondary_color','pdf_header','pdf_footer'],{system_name:'Kerber Controle Financeiro',brand_primary_color:'#c9a34a',brand_secondary_color:'#171717',pdf_header:'Kerber Imóveis'});setFormValues('reportSettings',['pdf_fields','report_default_filters','report_brokerages','report_export_format','report_default_period'],{pdf_fields:['cliente','imobiliaria','vgv'],report_default_filters:{},report_brokerages:[],report_export_format:'pdf',report_default_period:'month'});setFormValues('securitySettings',['session_timeout_minutes'],{session_timeout_minutes:60});$('#expectedTaxRate').value=settingsCache.default_tax_rate??0;startSessionTimeout();applyBranding()}
async function loadSettings(force=true){try{if(force||!settingsLoaded){const r=await api('settings.get');settingsCache=r.settings||{};settingsLoaded=true}renderSettingsData()}catch(e){console.error(e)}}
async function saveSettings(event,keys,msgId){event.preventDefault();const f=event.currentTarget,values={};try{keys.forEach(k=>{let v=f.elements[k].value;if(['default_tax_rate','broker_payout_rate','manager_payout_rate','director_payout_rate','invoice_default_tax_rate','invoice_followup_days','session_timeout_minutes','decimal_places'].includes(k))v=Number(v);if(k==='invoice_notifications')v=v==='true';if(['pdf_fields','report_default_filters','report_brokerages'].includes(k)){try{v=JSON.parse(v||'{}')}catch(e){throw new Error('JSON inválido no campo '+k)}}values[k]=v});await api('settings.update',{settings:values});Object.assign(settingsCache,values);if(values.session_timeout_minutes!==undefined)startSessionTimeout();if(values.brand_primary_color!==undefined||values.brand_secondary_color!==undefined||values.system_name!==undefined)applyBranding();$('#'+msgId).textContent='Configurações salvas com sucesso.';if(values.default_tax_rate!==undefined)$('#expectedTaxRate').value=values.default_tax_rate}catch(e){$('#'+msgId).textContent=e.message}}





function resetCatalogForm(){const f=$('#catalogForm');f.reset();f.dataset.id='';f.classList.add('hidden');$('#addCatalogButton').classList.remove('hidden');$('#catalogMessage').textContent='';renderCatalogFields()}
function showCatalogForm(){const f=$('#catalogForm');delete f.dataset.id;f.reset();renderCatalogFields();f.classList.remove('hidden');$('#addCatalogButton').classList.add('hidden');$('#catalogMessage').textContent=''}
function renderCatalogFields(row={}){const t=$('#catalogType').value;let s='<div class="field"><label>Nome</label><input name="name" required value="'+esc(row.name||'')+'"></div>';if(t==='brokers')s+='<div class="field"><label>Imobiliária</label><select name="brokerage_id" required>'+lookups.brokerages.map(x=>'<option value="'+x.id+'" '+(Number(row.brokerage_id)===Number(x.id)?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></div>';if(t==='builders')s+='<div class="field"><label>Comissão padrão (%) — opcional</label><input name="default_commission_rate" type="number" min="0" max="100" step=".0001" value="'+esc(row.default_commission_rate??'')+'"></div>';if(t==='developments')s+='<div class="field"><label>Construtora</label><select name="builder_id" required>'+lookups.builders.map(x=>'<option value="'+x.id+'" '+(Number(row.builder_id)===Number(x.id)?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></div>';$('#catalogFields').innerHTML=s}
function catalogTypeChanged(){const t=$('#catalogType').value;const isAdmins=t==='admins';resetCatalogEditState();resetCatalogForm();catalogBrokerageFilter='all';$('#brokerageFilters').classList.toggle('hidden',t!=='brokers');$('#catalogForm').classList.add('hidden');$('#addCatalogButton').classList.toggle('hidden',isAdmins);$('#catalogFields').classList.toggle('hidden',isAdmins);$('#catalogList').classList.toggle('hidden',isAdmins);$('#catalogAdmins').classList.toggle('hidden',!isAdmins);const feminine=['brokerages','builders','invoice_categories'].includes(t);$('#addCatalogButton').textContent='Adicionar '+(feminine?'Nova':'Novo');if(isAdmins)loadAdmins(false);else loadCatalog(false)}
let catalogEditMode=false;
let catalogPendingEdits=new Map();
let catalogBrokerageFilter='all';
function updateCatalogEditButtons(){
 $('#toggleCatalogEdit').textContent=catalogEditMode?'Cancelar edição':'Editar';
 const save=$('#saveCatalogEdits');if(save)save.classList.toggle('hidden',catalogPendingEdits.size===0);
}
function resetCatalogEditState(){
 catalogPendingEdits.clear();catalogEditMode=false;
 $('#catalogList').classList.remove('editing-catalog');
 updateCatalogEditButtons();
}
function toggleCatalogEditMode(){
 if(catalogEditMode){
  if(catalogPendingEdits.size){
   if(confirm('Existem alterações não salvas. Deseja salvar antes de sair? Clique em OK para salvar ou Cancelar para descartar.'))saveCatalogEdits();
   else{resetCatalogEditState();loadCatalog()}
  }else resetCatalogEditState();
  return;
 }
 catalogEditMode=true;$('#catalogList').classList.add('editing-catalog');updateCatalogEditButtons();
}
async function saveCatalogEdits(){
 if(!catalogPendingEdits.size)return;
 const changes=[...catalogPendingEdits.values()];
 try{
  for(const change of changes)await api('catalog.save',{type:$('#catalogType').value,item:change});
  catalogPendingEdits.clear();resetCatalogEditState();await loadCatalog();await loadLookups();
  $('#catalogMessage').textContent='Alterações salvas com sucesso.';
 }catch(error){alert('Não foi possível salvar todas as alterações: '+error.message);await loadCatalog()}
}
function catalogColumns(type){
 return type==='brokers'?['name','brokerage_name']:type==='builders'?['name','default_commission_rate']:type==='developments'?['name','builder_name']:['name'];
}
function catalogCellValue(row,field){return row[field]??'—'}
function setCatalogBrokerageFilter(id){
 if(catalogPendingEdits.size){alert('Salve ou cancele as edições antes de trocar a imobiliária.');return}
 catalogBrokerageFilter=String(id);renderCatalogBrokerageFilters();renderCatalogList();
}
function renderCatalogBrokerageFilters(){
 const wrap=$('#brokerageFilters');if(!wrap)return;
 const buttons=[{id:'all',name:'Todos'},...lookups.brokerages.map(item=>({id:String(item.id),name:item.name}))];
 wrap.innerHTML=buttons.map(item=>{const selected=catalogBrokerageFilter===String(item.id);return '<button type="button" class="filter-chip'+(selected?' active':'')+'" aria-pressed="'+selected+'" onclick="setCatalogBrokerageFilter(\''+esc(item.id)+'\')">'+esc(item.name)+'</button>'}).join('');
}
function renderCatalogList(){
 const t=$('#catalogType').value;const cols=catalogColumns(t);
 const labels={name:'Nome',brokerage_name:'Imobiliária',builder_name:'Construtora',default_commission_rate:'Comissão padrão (%)'};
 const visibleRows=t==='brokers'&&catalogBrokerageFilter!=='all'?catalogRows.filter(row=>String(row.brokerage_id)===catalogBrokerageFilter):catalogRows;
 $('#catalogList').innerHTML='<table><thead><tr>'+cols.map(field=>'<th>'+labels[field]+'</th>').join('')+'<th>Status</th><th>Ações</th></tr></thead><tbody>'+
  visibleRows.map(row=>'<tr data-catalog-id="'+row.id+'">'+cols.map(field=>'<td class="catalog-edit-cell" data-field="'+field+'" title="'+(catalogEditMode?'Clique para editar este campo':'')+'">'+esc(catalogCellValue(row,field))+'</td>').join('')+
  '<td>'+(row.active?'Ativo':'Inativo')+'</td><td class="catalog-actions">'+(row.active?'<button type="button" class="catalog-delete-button" title="Excluir cadastro" aria-label="Excluir cadastro" onclick="deactivateCatalog('+row.id+',event)">🗑</button><button type="button" class="catalog-deactivate-button" onclick="toggleCatalog('+row.id+',false,event)">Desativar</button>':'<button type="button" class="secondary" onclick="toggleCatalog('+row.id+',true,event)">Reativar</button>')+'</td></tr>').join('')+'</tbody></table>';
 $('#catalogList').querySelectorAll('.catalog-edit-cell').forEach(cell=>cell.addEventListener('click',()=>{if(catalogEditMode)editCatalogCell(cell)}));
 $('#catalogList').classList.toggle('editing-catalog',catalogEditMode);
}
async function loadCatalog(force=true){
 try{
  const t=$('#catalogType').value;if(t==='admins')return;
  if(force||!catalogLoaded[t]){catalogCache[t]=await api('catalog.list',{type:t});catalogLoaded[t]=true}
  catalogRows=catalogCache[t]||[];
  $('#brokerageFilters').classList.toggle('hidden',t!=='brokers');
  if(t==='brokers')renderCatalogBrokerageFilters();
  renderCatalogList();
 }catch(e){$('#catalogMessage').textContent=e.message}
}
function editCatalogCell(cell){
 if(cell.querySelector('input,select'))return;
 const row=catalogRows.find(item=>Number(item.id)===Number(cell.closest('tr').dataset.catalogId));if(!row)return;
 const field=cell.dataset.field;let control;
 if(field==='brokerage_name'||field==='builder_name'){
  const options=field==='brokerage_name'?lookups.brokerages:lookups.builders;
  const key=field==='brokerage_name'?'brokerage_id':'builder_id';
  control=document.createElement('select');control.dataset.key=key;
  control.innerHTML=options.map(item=>'<option value="'+item.id+'">'+esc(item.name)+'</option>').join('');
  control.value=String(row[key]??'');
 }else{
  control=document.createElement('input');control.value=String(row[field]??'');
  if(field==='default_commission_rate'){control.type='number';control.min='0';control.max='100';control.step='.0001'}else control.type='text';
 }
 control.className='catalog-inline-input';cell.textContent='';cell.appendChild(control);control.focus();if(control.select)control.select();
 const stage=()=>{
  const key=control.dataset.key||field;const item={...(catalogPendingEdits.get(Number(row.id))||row)};
  item[key]=field==='default_commission_rate'?(control.value===''?null:Number(control.value)):control.value;
  catalogPendingEdits.set(Number(row.id),item);updateCatalogEditButtons();
 };
 control.addEventListener('input',stage);control.addEventListener('change',stage);
 control.addEventListener('keydown',event=>{
  if(event.key==='Enter'){event.preventDefault();control.blur()}
  if(event.key==='Escape'){event.preventDefault();loadCatalog()}
 });
 control.addEventListener('blur',()=>{if(!catalogPendingEdits.has(Number(row.id)))cell.textContent=esc(catalogCellValue(row,field))},{once:true});
}
async function deactivateCatalog(id,event){
 if(event)event.stopPropagation();
 if(!confirm('Excluir este cadastro? Para preservar o histórico, o registro será desativado.'))return;
 try{await api('catalog.toggle',{type:$('#catalogType').value,id,active:false});await loadCatalog();await loadLookups()}
 catch(error){alert(error.message)}
}
async function toggleCatalog(id,active,event){
 if(event)event.stopPropagation();
 if(catalogPendingEdits.size){alert('Salve ou cancele as edições antes de alterar o status de um cadastro.');return}
 if(!confirm((active?'Reativar':'Desativar')+' este cadastro?'))return;
 try{await api('catalog.toggle',{type:$('#catalogType').value,id,active});await loadCatalog();await loadLookups()}
 catch(e){alert(e.message)}
}

async function loadAudit(force=true){try{if(force||!auditCache.loaded){auditCache.data=await api('audit.list');auditCache.loaded=true}const rows=auditCache.data||[];$('#auditList').innerHTML='<table><thead><tr><th>Data/hora</th><th>Administrador</th><th>Ação</th><th>Registro</th><th>Detalhes</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+new Date(r.created_at).toLocaleString('pt-BR')+'</td><td>'+esc(r.administrator_name||'—')+'</td><td>'+esc(r.action)+'</td><td>'+esc(r.entity_type)+' #'+esc(r.entity_id??'—')+'</td><td>'+esc(JSON.stringify(r.details))+'</td></tr>').join('')+'</tbody></table>'}catch(e){$('#auditList').textContent=e.message}}

async function loadAdmins(force=true){if(force||!adminCache.loaded){adminCache.data=await api('admins.list');adminCache.loaded=true}const a=adminCache.data||[];$('#adminList').innerHTML='<div class="table-wrap"><table><thead><tr><th>Nome</th><th>E-mail</th><th>Situação</th><th>Ações</th></tr></thead><tbody>'+a.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+esc(x.email)+'</td><td>'+(x.active?'Ativo':'Inativo')+'</td><td><button class="secondary" onclick="toggleAdmin('+x.id+','+(!x.active)+')">'+(x.active?'Desativar':'Reativar')+'</button><details><summary>Alterar senha</summary><form class="password-form" onsubmit="changeAdminPassword(event,'+x.id+')" style="min-width:250px;padding:10px 0"><div class="field"><label>Nova senha (8 a 128 caracteres, 1 número e 1 caractere especial)</label><input name="password" type="password" minlength="8" maxlength="128" pattern="(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8,128}" title="Use pelo menos 8 caracteres, incluindo 1 número e 1 caractere especial." autocomplete="new-password" required></div><div class="field" style="margin-top:8px"><label>Confirmar nova senha</label><input name="confirmPassword" type="password" minlength="8" maxlength="128" pattern="(?=.*[0-9])(?=.*[^A-Za-z0-9]).{8,128}" title="Use pelo menos 8 caracteres, incluindo 1 número e 1 caractere especial." autocomplete="new-password" required></div><div class="form-actions"><button type="submit">Salvar nova senha</button></div><p class="muted password-message"></p></form></details></td></tr>').join('')+'</tbody></table></div>'}
async function changeAdminPassword(event,id){event.preventDefault();const form=event.currentTarget;const data=Object.fromEntries(new FormData(form));const message=form.querySelector('.password-message');message.textContent='';if(data.password!==data.confirmPassword){message.textContent='As senhas não coincidem.';return}if(data.password.length<8||data.password.length>128||!/[0-9]/.test(data.password)||! /[^A-Za-z0-9]/.test(data.password)){message.textContent='Use pelo menos 8 caracteres, incluindo 1 número e 1 caractere especial.';return}if(!confirm('Confirmar a alteração da senha deste administrador?'))return;try{await api('admins.password',{adminId:id,password:data.password});form.reset();message.textContent='Senha alterada com sucesso.'}catch(error){message.textContent=error.message}}

async function toggleAdmin(id,active){try{await api('admins.toggle',{adminId:id,active});loadAdmins()}catch(e){alert(e.message)}}

/* =========================================================
   Inicialização e eventos
   Os elementos são resolvidos após o DOM estar pronto.
   Um componente ausente não deve interromper os demais.
   ========================================================= */
function bindEvent(selector, eventName, handler) {
  const element = $(selector);
  if (!element) {
    console.warn('[Kerber Financeiro] Elemento não encontrado; evento ignorado:', selector, eventName);
    return false;
  }
  element.addEventListener(eventName, handler);
  return true;
}

function initializeEventHandlers() {
  applySignatureDateLimit();
  bindEvent('#saveCatalogEdits', 'click', saveCatalogEdits);
  document.addEventListener('click', event => {
    if (!catalogEditMode || !catalogPendingEdits.size) return;
    const inside = event.target.closest('#settings-catalogs');
    if (inside) return;
    if (confirm('Você fez alterações que ainda não foram salvas. Deseja salvar antes de sair? Clique em OK para salvar ou Cancelar para descartar.')) saveCatalogEdits();
    else { resetCatalogEditState(); loadCatalog(); }
  });
  bindEvent('#brokerage', 'change', fillBrokers);
  bindEvent('#loginForm', 'submit', async e => {
    e.preventDefault();
    $('#loginError').textContent = '';
    try {
      const f = Object.fromEntries(new FormData(e.target));
      const { error } = await supabaseClient.auth.signInWithPassword({ email: f.email, password: f.password });
      if (error) throw error;
      const s = await api('session');
      await enterApplication(s.administrator.name);
    } catch (err) {
      await supabaseClient.auth.signOut();
      $('#loginError').textContent = err.message;
    }
  });
  bindEvent('#builder', 'change', () => {
    const option = $('#builder').selectedOptions[0];
    const rate = option?.dataset.rate;
    if (rate !== undefined && rate !== '') { const field = $('#saleForm').elements.commissionRate; field.value = rate; formatSaleField(field); }
  });
  bindEvent('#saleForm', 'submit', async e => {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form));
    const rateField=form.elements.commissionRate;
    const manualField=form.elements.grossCommissionOverride;
    const hasManual=manualField.value.trim()!=='';
    rateField.setCustomValidity('');
    manualField.setCustomValidity('');
    if (!hasManual && !rateField.value.trim()) {
      rateField.setCustomValidity('Informe o percentual ou a comissão bruta manual.');
      rateField.reportValidity();
      return;
    }
    for (const name of ['gvv','commissionRate']) {
      if(name==='commissionRate' && !rateField.value.trim() && hasManual){values[name]='';continue;}
      const field = form.elements[name];
      const n = parseSaleNumber(field.value);
      if (!Number.isFinite(n) || n < 0 || (name === 'commissionRate' && n > 100)) {
        field.setCustomValidity('Informe um valor válido' + (name === 'commissionRate' ? ' entre 0 e 100%.' : ' em reais.'));
        field.reportValidity();
        return;
      }
      values[name] = n;
    }
    const today = localDateISO();
    const dateInput = form.elements.signatureDate;
    dateInput.max = today;
    if (!values.signatureDate || values.signatureDate > today) {
      $('#saleMessage').textContent = 'A data de assinatura deve ser hoje ou uma data anterior. Datas futuras não são permitidas.';
      dateInput.setCustomValidity('Selecione hoje ou uma data anterior.');
      dateInput.reportValidity();
      dateInput.setCustomValidity('');
      return;
    }
    const id = form.dataset.editId;
    if (form.dataset.saving === 'true') return;
    const submitButton = $('#saleSubmitButton');
    const originalLabel = submitButton.textContent;
    form.dataset.saving = 'true';
    submitButton.disabled = true;
    submitButton.textContent = id ? 'Salvando alterações…' : 'Salvando venda…';
    $('#saleMessage').textContent = '';
    showInvoiceStatusFeedback(id ? 'Salvando alterações da venda…' : 'Salvando venda…');
    try {
      if (id) {
        await api('sales.update', { saleId: Number(id), sale: values });
        cancelSaleEdit();
        showTab('sales');
      } else {
        await api('sales.create', { sale: values });
        form.reset();
        await loadLookups();
      }
      $('#saleMessage').textContent = id ? 'Venda atualizada com sucesso.' : 'Venda cadastrada com sucesso.';
      showInvoiceStatusFeedback(id ? 'Venda atualizada com sucesso.' : 'Venda cadastrada com sucesso.');
      if (!id) showTab('sales');
    } catch (err) {
      $('#saleMessage').textContent = err.message;
      showInvoiceStatusFeedback('Não foi possível salvar a venda. Verifique os dados e tente novamente.', true);
    } finally {
      delete form.dataset.saving;
      submitButton.disabled = false;
      submitButton.textContent = originalLabel;
    }
  });
  bindEvent('#financeSettings', 'submit', e => saveSettings(e, ['default_tax_rate','broker_payout_rate','manager_payout_rate','director_payout_rate','decimal_places','rounding_mode'], 'financeMessage'));
  bindEvent('#invoiceSettings', 'submit', e => saveSettings(e, ['invoice_required_fields','invoice_followup_days','invoice_notifications','invoice_categories_notes'], 'invoiceMessage'));
  bindEvent('#brandingSettings', 'submit', e => saveSettings(e, ['system_name','logo_url','brand_primary_color','brand_secondary_color','pdf_header','pdf_footer'], 'brandingMessage'));
  bindEvent('#reportSettings', 'submit', e => saveSettings(e, ['pdf_fields','report_default_filters','report_brokerages','report_export_format','report_default_period'], 'reportMessage'));
  bindEvent('#securitySettings', 'submit', e => saveSettings(e, ['session_timeout_minutes'], 'securityMessage'));
  bindEvent('#catalogForm', 'submit', async e => {
    e.preventDefault();
    const item = Object.fromEntries(new FormData(e.currentTarget));
    if (e.currentTarget.dataset.id) item.id = Number(e.currentTarget.dataset.id);
    if (item.brokerage_id) item.brokerage_id = Number(item.brokerage_id);
    if (item.builder_id) item.builder_id = Number(item.builder_id);
    if (item.default_commission_rate === '') item.default_commission_rate = null;
    try {
      await api('catalog.save', { type: $('#catalogType').value, item });
      $('#catalogMessage').textContent = 'Cadastro salvo.';
      resetCatalogForm();
      await loadCatalog();
      await loadLookups();
    } catch (err) {
      $('#catalogMessage').textContent = err.message;
    }
  });
  bindEvent('#adminForm', 'submit', async e => {
    e.preventDefault();
    try {
      await api('admins.create', Object.fromEntries(new FormData(e.target)));
      e.target.reset();
      await loadAdmins();
    } catch (err) {
      alert(err.message);
    }
  });
}

async function initializeApp() {
  initializeEventHandlers();
  await boot();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initializeApp, { once: true });
} else {
  initializeApp();
}


/* Multi-selection filters: empty selection means all. */
const multiFilterState={};
const filterSearchState={};
function multiMatches(key,id){const set=multiFilterState[key];return !set||!set.size||set.has(String(id))}
function multiToggle(key,id){const set=multiFilterState[key]||(multiFilterState[key]=new Set());if(id==='all')set.clear();else if(set.has(id))set.delete(id);else set.add(id);const prefix=key.startsWith('sales')?'sales':key.startsWith('invoice')?'invoice':key.startsWith('payment')?'payment':'home';if(prefix==='sales')loadSales(false);else if(prefix==='invoice')loadInvoiceControl(false);else if(prefix==='payment')loadPayments(false);else loadHome(false)}
function multiBrokerages(prefix){const wrap=document.getElementById(prefix+'BrokerageFilters');if(!wrap)return;const key=prefix+'Brokerage';const items=lookups.brokerages.filter(x=>String(x.name||'').trim().toLocaleLowerCase('pt-BR')!=='sem agenciador');wrap.innerHTML='';for(const item of [{id:'all',name:'Todos'},...items]){const id=String(item.id),button=document.createElement('button');button.type='button';const selected=id==='all'?!multiFilterState[key]?.size:!!multiFilterState[key]?.has(id);button.className='filter-chip'+(selected?' active':'');button.setAttribute('aria-pressed',String(selected));button.textContent=item.name;button.onclick=()=>multiToggle(key,id);wrap.appendChild(button)}}
function multiSelect(prefix,type,items){const key=prefix+type,id=key+'Filter',select=document.getElementById(id);if(!select)return;let details=document.getElementById(id+'Multi');if(!details){details=document.createElement('details');details.id=id+'Multi';details.className='multi-filter';select.insertAdjacentElement('afterend',details);select.style.display='none';select.removeAttribute('onchange');}const set=multiFilterState[key]||(multiFilterState[key]=new Set());const allowed=new Set(items.map(x=>String(x.id)));for(const value of set)if(!allowed.has(value))set.delete(value);const wasOpen=details.open;details.innerHTML='';const summary=document.createElement('summary');summary.textContent=set.size?set.size+' selecionado(s)':(type==='Builder'?'Todas':'Todos');details.appendChild(summary);const menu=document.createElement('div');menu.className='multi-filter-options';const search=document.createElement('input');search.type='search';search.placeholder='Pesquisar...';search.setAttribute('aria-label','Pesquisar '+(type==='Builder'?'construtoras':'corretores'));search.className='filter-search';search.value=filterSearchState[key]||'';search.oninput=()=>{filterSearchState[key]=search.value;const q=normalizeFilterSearch(search.value);menu.querySelectorAll('label').forEach(label=>{label.hidden=!normalizeFilterSearch(label.textContent).includes(q)})};const searchHeader=document.createElement('div');searchHeader.className='filter-search-header';searchHeader.appendChild(search);menu.appendChild(searchHeader);const options=document.createElement('div');options.className='filter-options-list';for(const item of [{id:'all',name:type==='Builder'?'Todas':'Todos'},...items]){const value=String(item.id),label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.checked=value==='all'?set.size===0:set.has(value);input.onchange=()=>multiToggle(key,value);label.className='filter-option'+(input.checked?' selected':'');input.addEventListener('change',()=>label.classList.toggle('selected',input.checked));label.append(input,document.createTextNode(' '+item.name));options.appendChild(label)}menu.appendChild(options);details.appendChild(menu);search.oninput();details.open=wasOpen;}
function multiRender(prefix){multiBrokerages(prefix);multiSelect(prefix,'Builder',lookups.builders);const selected=multiFilterState[prefix+'Brokerage'];const brokers=lookups.brokers.filter(x=>!selected?.size||selected.has(String(x.brokerage_id))).slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR'));multiSelect(prefix,'Broker',brokers)}
function renderSalesBrokerageFilters(){multiRender('sales')}


function renderInvoiceFilters(){multiRender('invoice')}
function renderHomeBrokerageFilters(){multiRender('home')}


function normalizeFilterSearch(value){return String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim()}

// Fecha os filtros ao clicar fora, preservando as opções selecionadas.
document.addEventListener('click', function(event) {
  document.querySelectorAll('.multi-filter[open]').forEach(function(filter) {
    if (!filter.contains(event.target)) filter.open = false;
  });
});

setupSaleNumberFields();

let advanceData={people:[],advances:[],invoices:[]};
function advancePersonFor(payment,role){
 return advanceData.people.find(p=>
  (role==='broker'||role==='agency')
   ? p.role==='broker'&&Number(p.broker_id)===Number(role==='agency'?payment.agency_broker_id:payment.broker_id)
   : p.role===role&&(role==='manager'?Number(p.brokerage_id)===Number(payment.brokerage_id):true)
 );
}
function advancePersonLabel(p){return (p.role==='broker'?'Corretor / agenciador':p.role==='manager'?'Gerente':'Diretor')+' · '+p.name+(p.brokerage_name?' · '+p.brokerage_name:'')}
function renderAdvanceBeneficiaryOptions(){
 const roleSelect=$('#advanceRole'),brokerageSelect=$('#advanceBeneficiaryBrokerage'),brokerageField=$('#advanceBeneficiaryBrokerageField'),personSelect=$('#advancePerson');
 const role=roleSelect.value,previousBrokerage=brokerageSelect.value,previousPerson=personSelect.value;
 const needsBrokerage=role==='broker'||role==='manager';
 brokerageField.classList.toggle('hidden',!needsBrokerage);
 brokerageSelect.disabled=!needsBrokerage;
 const brokerages=[...new Map((advanceData.people||[]).filter(p=>p.role===role&&p.brokerage_id).map(p=>[String(p.brokerage_id),{id:p.brokerage_id,name:p.brokerage_name||'Imobiliária'}])).values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
 brokerageSelect.innerHTML='<option value="">Selecione a imobiliária</option>'+brokerages.map(b=>'<option value="'+Number(b.id)+'">'+esc(b.name)+'</option>').join('');
 if(brokerages.some(b=>String(b.id)===previousBrokerage))brokerageSelect.value=previousBrokerage;
 const canChoose=role==='director'||(needsBrokerage&&Boolean(brokerageSelect.value));
 const people=(advanceData.people||[]).filter(p=>p.role===role&&(!needsBrokerage||String(p.brokerage_id)===brokerageSelect.value)).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
 personSelect.disabled=!canChoose;
 personSelect.innerHTML='<option value="">'+(role?(needsBrokerage&&!brokerageSelect.value?'Selecione a imobiliária primeiro':'Selecione a pessoa'):'Selecione primeiro o tipo')+'</option>'+people.map(p=>'<option value="'+Number(p.id)+'">'+esc(p.name)+'</option>').join('');
 if(people.some(p=>String(p.id)===previousPerson))personSelect.value=previousPerson;
}
async function loadAdvances(){
 try{
  advanceData=await api('advances.list');
  await loadReceipts();
  renderAdvanceBeneficiaryOptions();refreshAdvanceInvoices();renderAdvanceOverview();renderAdvanceHistory();
 }catch(e){$('#advanceOverview').innerHTML='<p class="muted">'+esc(e.message)+'</p>';$('#advanceList').textContent=e.message}
}
function advanceFilteredRows(){
 const personId=$('#advanceHistoryPerson')?.value||'all';
 const brokerageId=$('#advanceHistoryBrokerage')?.value||'all';
 const from=$('#advanceHistoryFrom')?.value||'';
 const to=$('#advanceHistoryTo')?.value||'';
 return advanceData.advances.filter(a=>
  (personId==='all'||String(a.person_id)===personId)&&
  (brokerageId==='all'||String(a.brokerage_id||'')===brokerageId)&&
  (!from||String(a.created_at).slice(0,10)>=from)&&
  (!to||String(a.created_at).slice(0,10)<=to)
 );
}
function renderAdvanceOverview(){
 const rows=advanceData.advances||[];
 const totalBalance=rows.reduce((sum,a)=>sum+Math.max(0,Number(a.balance||0)),0);
 const peopleWithBalance=new Set(rows.filter(a=>Number(a.balance)>0.009).map(a=>Number(a.person_id))).size;
 const pendingCapacityByPerson=new Map();
 for(const person of advanceData.people||[]){
  const capacity=(advanceData.invoices||[]).filter(invoice=>
   person.role==='director'||
   (person.role==='manager'&&Number(person.brokerage_id)===Number(invoice.brokerage_id))||
   (person.role==='broker'&&(Number(person.broker_id)===Number(invoice.broker_id)||Number(person.broker_id)===Number(invoice.agency_broker_id)))
  ).reduce((sum,invoice)=>sum+advanceInvoiceShare(person,invoice),0);
  const outstanding=rows.filter(a=>Number(a.person_id)===Number(person.id)).reduce((sum,a)=>sum+Math.max(0,Number(a.balance||0)),0);
  pendingCapacityByPerson.set(Number(person.id),Math.min(outstanding,capacity));
 }
 const totalPendingDiscountable=[...pendingCapacityByPerson.values()].reduce((sum,value)=>sum+value,0);
 $('#advanceOverview').innerHTML=
  '<div class="advance-kpi-grid">'+
   '<article class="advance-kpi"><span>Saldo em aberto</span><strong>'+money(totalBalance)+'</strong><small>Adiantamentos que ainda precisam ser descontados</small></article>'+
   '<article class="advance-kpi"><span>Disponível para desconto em notas emitidas</span><strong>'+money(totalPendingDiscountable)+'</strong><small>Comissões de notas emitidas aguardando pagamento, limitadas ao saldo dos adiantamentos</small></article>'+
   '<article class="advance-kpi"><span>Beneficiários com saldo</span><strong>'+peopleWithBalance+'</strong><small>'+rows.length+' lançamento(s) no histórico</small></article>'+
  '</div>';
 const grouped=new Map();
 for(const a of rows){
  const id=Number(a.person_id);
  if(!grouped.has(id))grouped.set(id,{id,name:a.person_name,role:a.role,brokerage:a.brokerage_name||'',principal:0,total:0,deducted:0,balance:0,count:0});
  const g=grouped.get(id);g.principal+=Number(a.principal||0);g.total+=Number(a.total||0);g.deducted+=Number(a.deducted||0);g.balance+=Math.max(0,Number(a.balance||0));g.count++;
 }
 const people=[...grouped.values()].sort((a,b)=>b.balance-a.balance||a.name.localeCompare(b.name,'pt-BR'));
 $('#advanceBeneficiaries').innerHTML=people.length?people.map(p=>{
  const paid=p.total>0?Math.min(100,p.deducted/p.total*100):100;
  const role=p.role==='broker'?'Corretor / agenciador':p.role==='manager'?'Gerente':'Diretor';
  return '<article class="advance-person-card"><div class="advance-person-heading"><div><strong>'+esc(p.name)+'</strong><small>'+role+(p.brokerage?' · '+esc(p.brokerage):'')+'</small></div><span>'+p.count+' adiantamento(s)</span></div>'+
   '<div class="advance-person-values"><div><small>Concedido</small><strong>'+money(p.principal)+'</strong></div><div><small>Descontado</small><strong>'+money(p.deducted)+'</strong></div><div><small>Em aberto</small><strong class="advance-open-value">'+money(p.balance)+'</strong></div></div>'+
   '<div class="advance-progress" role="progressbar" aria-label="Percentual descontado de '+esc(p.name)+'" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+paid.toFixed(1)+'"><span style="width:'+paid.toFixed(1)+'%"></span></div><small class="advance-progress-caption">'+paid.toLocaleString('pt-BR',{maximumFractionDigits:1})+'% do total previsto já descontado</small></article>';
 }).join(''):'<p class="muted">Ainda não há adiantamentos registrados.</p>';
 const brokerageSelect=$('#advanceHistoryBrokerage'),personSelect=$('#advanceHistoryPerson');
 const oldBrokerage=brokerageSelect.value,oldPerson=personSelect.value;
 const brokerages=[...new Map(advanceData.people.filter(p=>p.brokerage_id).map(p=>[String(p.brokerage_id),{id:p.brokerage_id,name:p.brokerage_name}])).values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
 brokerageSelect.innerHTML='<option value="all">Todas as imobiliárias</option>'+brokerages.map(b=>'<option value="'+Number(b.id)+'">'+esc(b.name)+'</option>').join('');
 brokerageSelect.value=brokerages.some(b=>String(b.id)===oldBrokerage)?oldBrokerage:'all';
 renderAdvanceHistoryBeneficiaries(oldPerson);
}
function renderAdvanceHistoryBeneficiaries(preferredPerson){
 const brokerageSelect=$('#advanceHistoryBrokerage'),personSelect=$('#advanceHistoryPerson');
 const brokerageId=brokerageSelect.value||'all',previous=preferredPerson??personSelect.value;
 const people=(advanceData.people||[]).filter(p=>brokerageId==='all'||String(p.brokerage_id||'')===brokerageId)
  .sort((a,b)=>advancePersonLabel(a).localeCompare(advancePersonLabel(b),'pt-BR'));
 personSelect.innerHTML='<option value="all">Todos os beneficiários</option>'+people.map(p=>'<option value="'+Number(p.id)+'">'+esc(advancePersonLabel(p))+'</option>').join('');
 personSelect.value=people.some(p=>String(p.id)===previous)?previous:'all';
}
function advanceInvoiceShare(person,invoice){
 if(!person||!invoice)return 0;
 const recipient=person.role==='director'?'director':person.role==='manager'?'manager':invoice.agency_broker_id!=null&&Number(person.broker_id)===Number(invoice.agency_broker_id)?'agency':'broker';
 if(invoice[recipient+'_paid_at'])return 0;
 const net=Math.round((Number(invoice.gross_amount)*(1-Number(invoice.tax_rate)/100)+Number.EPSILON)*100)/100;
 const rates=advanceData.rates||{broker:45,manager:5,director:2.5};
 let rate=0;
 if(person.role==='manager')rate=Number(rates.manager);
 else if(person.role==='director')rate=Number(rates.director);
 else if(person.role==='broker'&&Number(person.broker_id)===Number(invoice.agency_broker_id)&&invoice.agency_broker_id!=null)rate=16.6667;
 else if(person.role==='broker'&&invoice.agency_broker_id!=null)rate=33.3333;
 else if(person.role==='broker')rate=Number(rates.broker);
 if(invoice[recipient+'_payout_rate']!=null)rate=Number(invoice[recipient+'_payout_rate']);
 return Math.round((net*rate/100+Number.EPSILON)*100)/100;
}
function refreshAdvanceInvoices(){
 const p=advanceData.people.find(x=>Number(x.id)===Number($('#advancePerson').value));
 const sel=$('#advanceInvoice'),old=sel.value;
 const rows=advanceData.invoices.filter(i=>p&&advanceAvailableShare(p,i)>0&&(p.role==='director'||(p.role==='manager'&&Number(p.brokerage_id)===Number(i.brokerage_id))||(p.role==='broker'&&(Number(p.broker_id)===Number(i.broker_id)||Number(p.broker_id)===Number(i.agency_broker_id)))));
 sel.innerHTML='<option value="">Selecione a nota</option>'+rows.map(i=>'<option value="'+Number(i.id)+'">Nota Nº '+esc(i.invoice_number)+' · '+esc(i.client_name)+(i.paid?' · Aguardando repasse':' · Aguardando pagamento')+' · Disponível: '+money(advanceAvailableShare(p,i))+'</option>').join('');
 sel.value=old;
 const linked=$('#advanceType').value==='invoice';$('#advanceInvoiceField').classList.toggle('hidden',!linked);sel.required=linked;sel.disabled=!linked;
 updateAdvanceShare();
}
function advanceAlreadyGranted(person,invoice){
 if(!person||!invoice)return 0;
 return (advanceData.advances||[]).filter(a=>Number(a.person_id)===Number(person.id)&&Number(a.invoice_id)===Number(invoice.id)).reduce((sum,a)=>sum+Number(a.principal||0),0);
}
function advanceAvailableShare(person,invoice){
 return Math.max(0,Math.round((advanceInvoiceShare(person,invoice)-advanceAlreadyGranted(person,invoice)+Number.EPSILON)*100)/100);
}
function updateAdvanceShare(){
 const p=advanceData.people.find(x=>Number(x.id)===Number($('#advancePerson').value));
 const invoice=advanceData.invoices.find(i=>Number(i.id)===Number($('#advanceInvoice').value));
 const linked=$('#advanceType').value==='invoice';
 const input=$('#advancePrincipal');
 if(linked&&invoice){
  const share=advanceInvoiceShare(p,invoice),used=advanceAlreadyGranted(p,invoice),available=advanceAvailableShare(p,invoice);
  input.max=String(available);
  $('#advanceShare').textContent='Sua participação: '+money(share)+'. Já adiantado nesta nota: '+money(used)+'. Disponível para novo adiantamento: '+money(available)+'.';
 }else{input.removeAttribute('max');$('#advanceShare').textContent=linked?'Selecione uma nota para consultar sua participação.':'Adiantamento avulso sem vínculo com nota.';}
}
function advanceHistoryStatus(a){
 const dates=[...new Set((a.deductions||[]).map(d=>formatDate(d.date)))];
 const finished=Number(a.balance)<=0.009&&dates.length>0;
 return finished?'Finalizado · Descontado em '+dates.join(' e '):'Pendente · Pago em '+formatDate(a.created_at);
}
function advanceHistoryReceipt(a){
 if(!receiptCache['receipt:advance:'+a.id])return receiptField('advance',Number(a.id));
 return '<button type="button" class="secondary" onclick="openAdvanceReceipt('+Number(a.id)+')">Ver comprovante</button>';
}
function renderAdvanceHistory(){
 const rows=advanceFilteredRows();
 $('#advanceList').innerHTML=rows.length?'<div class="advance-table-wrap"><table class="advance-history-table"><thead><tr><th>Data</th><th>Beneficiário</th><th>Origem</th><th>Concedido</th><th>Total previsto</th><th>Descontado</th><th>Saldo</th><th>Comprovante</th></tr></thead><tbody>'+rows.map(a=>'<tr><td>'+esc(advanceHistoryStatus(a))+'</td><td><strong>'+esc(a.person_name)+'</strong><small>'+esc(a.brokerage_name||'')+'</small></td><td>'+(a.invoice_id?'Nota Nº '+esc(a.invoice_number||'—')+' · '+esc(a.client_name||''):'Avulso')+'</td><td>'+money(a.principal)+'</td><td>'+money(a.total)+'</td><td>'+money(a.deducted)+'</td><td><strong class="'+(Number(a.balance)>0.009?'advance-open-value':'advance-settled-value')+'">'+money(Math.max(0,Number(a.balance||0)))+'</strong></td><td class="advance-receipt-cell">'+advanceHistoryReceipt(a)+'</td></tr>').join('')+'</tbody></table></div>':'<p class="muted">Nenhum adiantamento encontrado para os filtros selecionados.</p>';
}
$('#advanceHistoryBrokerage')?.addEventListener('change',()=>{renderAdvanceHistoryBeneficiaries();renderAdvanceHistory()});
['advanceHistoryPerson','advanceHistoryFrom','advanceHistoryTo'].forEach(id=>$('#'+id)?.addEventListener('change',renderAdvanceHistory));

async function loadPeopleSettings(){
 try{
  advanceData=await api('advances.list');
  $('#peopleSettings').innerHTML=advanceData.people.filter(p=>p.role!=='broker').map(p=>'<form class="grid person-name-form" data-person="'+Number(p.id)+'"><div class="field"><label>'+esc(p.role==='director'?'Diretor':'Gerente · '+p.brokerage_name)+'</label><input name="personName" required maxlength="160" value="'+esc(p.name)+'"></div><div class="form-actions"><button>Salvar nome</button></div><p role="status"></p></form>').join('');
  document.querySelectorAll('.person-name-form').forEach(f=>f.onsubmit=async e=>{e.preventDefault();const msg=f.querySelector('[role=status]');try{await api('advances.rename',{personId:Number(f.dataset.person),name:f.elements.personName.value});msg.textContent='Nome atualizado. Histórico preservado.'}catch(err){msg.textContent=err.message}});
 }catch(e){$('#peopleSettings').textContent=e.message}
}
$('#advanceRole').addEventListener('change',()=>{renderAdvanceBeneficiaryOptions();refreshAdvanceInvoices()});
$('#advanceBeneficiaryBrokerage').addEventListener('change',()=>{renderAdvanceBeneficiaryOptions();refreshAdvanceInvoices()});
$('#advancePerson').addEventListener('change',refreshAdvanceInvoices);
$('#advanceType').addEventListener('change',refreshAdvanceInvoices);
$('#advanceInvoice').addEventListener('change',updateAdvanceShare);
function updateAdvanceTotal(){const v=parseSaleNumber($('#advancePrincipal').value) || 0,r=Number($('#advanceRate').value);$('#advanceTotal').textContent=money(v*(1+r/100))}
$('#advancePrincipal').addEventListener('input',updateAdvanceTotal);
$('#advanceRate').addEventListener('input',updateAdvanceTotal);
$('#advanceForm').addEventListener('submit',async e=>{
 e.preventDefault();const form=e.currentTarget,b=form.querySelector('button'),msg=$('#advanceMessage');b.disabled=true;
 try{
  const linked=$('#advanceType').value==='invoice',p=advanceData.people.find(x=>Number(x.id)===Number($('#advancePerson').value)),inv=advanceData.invoices.find(x=>Number(x.id)===Number($('#advanceInvoice').value)),principal=parseSaleNumber($('#advancePrincipal').value) || 0;
  if(linked&&(!inv||principal>advanceAvailableShare(p,inv)))throw new Error('O valor informado ultrapassa o saldo disponível da sua comissão nesta nota. Considere os adiantamentos anteriores.');
  await api('advances.create',{personId:Number($('#advancePerson').value),invoiceId:linked?Number($('#advanceInvoice').value):null,principal,rate:Number($('#advanceRate').value),note:$('#advanceNote').value});
  form.reset();updateAdvanceTotal();await loadAdvances();msg.textContent='Adiantamento salvo com sucesso.';paymentCache=null;
 }catch(err){msg.textContent=err.message}finally{b.disabled=false}
});

/* Sincronização entre abas: somente gravações concluídas geram atualização. */
const financeSyncKey='kerber-financeiro-change-v1';
let financeSyncPending=false;
let financeSyncDirty=false;
function notifyFinanceChange(){
 try{localStorage.setItem(financeSyncKey,Date.now()+':'+Math.random().toString(36).slice(2));}catch(_){}
}
function applyFinanceSync(){
 if(!financeSyncPending||financeSyncDirty||document.visibilityState!=='visible')return;
 financeSyncPending=false;
 location.reload();
}
window.addEventListener('storage',e=>{
 if(e.key!==financeSyncKey||!e.newValue)return;
 financeSyncPending=true;
 applyFinanceSync();
});
// Não descartar preenchimentos ainda não salvos em outra aba.
document.addEventListener('input',e=>{
 if(e.target.matches('input,select,textarea'))financeSyncDirty=true;
});
document.addEventListener('change',e=>{
 if(e.target.matches('input,select,textarea'))financeSyncDirty=true;
});
document.addEventListener('submit',e=>{
 const form=e.target;
 setTimeout(()=>{
  if(!form.isConnected||form.matches(':invalid'))return;
  // A conclusão das gravações é tratada pela API; não recarregar durante edição.
 },0);
});
document.addEventListener('reset',()=>{
 setTimeout(()=>{financeSyncDirty=false;applyFinanceSync()},0);
});
document.addEventListener('visibilitychange',applyFinanceSync);
window.addEventListener('focus',applyFinanceSync);

function advanceDiscountValue(field){
 const digits=String(field?.value||'').replace(/\D/g,'');
 return Number(digits||0)/100;
}
function validateAdvanceDiscount(field){
 const amount=advanceDiscountValue(field),limit=Number(field.dataset.max||0);
 field.setCustomValidity(amount>limit+0.000001?'O desconto não pode ultrapassar o saldo disponível.':'');
 return field.reportValidity();
}
function formatAdvanceDiscount(field){
 const amount=advanceDiscountValue(field);
 field.dataset.edited='true';
 field.value=money(amount);
 field.setCustomValidity('');
 field.setSelectionRange(field.value.length,field.value.length);
 updateAdvancePayoutAction(field);
}

// Revalidar as duas formas alternativas de comissão ao editar qualquer uma delas.
{ const form=document.querySelector('#saleForm');
  if(form) for(const field of [form.elements.commissionRate,form.elements.grossCommissionOverride])
    field.addEventListener('input',()=>form.elements.commissionRate.setCustomValidity(''));
}

// Máscara monetária do adiantamento; a API recebe o valor numérico.
{ const field=document.querySelector('#advancePrincipal');
  if(field) field.addEventListener('input',()=>{
    const digits=field.value.replace(/\D/g,'');
    if(!digits){field.value='';return;}
    const cents=Number(digits);
    if(!Number.isSafeInteger(cents))return;
    field.value=money(cents/100);
    field.setSelectionRange(field.value.length,field.value.length);
    updateAdvanceTotal();
  });
}

function openAdvanceReceipt(id){return openReceipt('advance',id,'')}
let paymentSyncRunning=false;
setInterval(async()=>{
 const tab=document.getElementById('tab-payments');
 if(document.hidden||!tab||tab.classList.contains('hidden')||paymentSyncRunning||payoutPending.size)return;
 paymentSyncRunning=true;
 try{sales=await api('sales.list');salesLoaded=true;await loadPayments(true)}
 catch(error){console.warn('Sincronização de pagamentos indisponível',error)}
 finally{paymentSyncRunning=false}
},30000);
