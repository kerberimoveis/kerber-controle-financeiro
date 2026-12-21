const $=s=>document.querySelector(s);let lookups={brokerages:[],brokers:[],builders:[]},sales=[];
let settingsCache={},catalogRows=[];
let lookupsLoaded=false,settingsLoaded=false,salesLoaded=false,homeData=null;
const catalogCache={},catalogLoaded={},adminCache={data:null,loaded:false},auditCache={data:null,loaded:false};
let homeBrokerageFilter='all';
const supabaseClient=window.supabase.createClient('https://onspunarilnyylvjxacs.supabase.co','sb_publishable_ndBT9AvNuVgLMjCm_8S2ng_gEAG4cyV',{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const money=v=>Number(v||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
function localDateISO(){const d=new Date();const y=d.getFullYear();const m=String(d.getMonth()+1).padStart(2,'0');const day=String(d.getDate()).padStart(2,'0');return y+'-'+m+'-'+day;}
function applySignatureDateLimit(){const input=$('#saleForm')?.elements?.signatureDate;if(input)input.max=localDateISO();}const formatDate=v=>{if(!v)return '—';const p=String(v).slice(0,10).split('-');return p.length===3?p[2]+'/'+p[1]+'/'+p[0]:'—'};
async function api(action,payload={}){const {data,error}=await supabaseClient.functions.invoke('financeiro-api',{body:{action,...payload}});if(error)throw new Error(data?.error||error.message||'Falha na solicitação');if(data?.error)throw new Error(data.error);if((action.startsWith('sales.')&&!['sales.list','sales.recent'].includes(action))||action.startsWith('invoices.')){salesLoaded=false;homeData=null}if(action.startsWith('catalog.')&&!action.endsWith('.list')){const type=payload.type||$('#catalogType')?.value;if(type)catalogLoaded[type]=false}if(action.startsWith('admins.')&&!action.endsWith('.list'))adminCache.loaded=false;return data}
function showMainMenu(){showTab('home')}
function showTab(t){document.querySelectorAll('[id^=tab-]').forEach(x=>x.classList.add('hidden'));$('#tab-'+t).classList.remove('hidden');const activeTab=t==='new'?'sales':t;document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x.dataset.tab===activeTab));$('#backButton').classList.add('hidden');$('#pageTitle').textContent=({home:'Painel financeiro',sales:'Vendas',new:'Cadastro de venda',invoices:'Notas',advances:'Adiantamentos',settings:'Configurações'})[t]||'Kerber Financeiro';$('#pageSubtitle').textContent=({home:'Visão consolidada das quatro imobiliárias',sales:'Consulte e gerencie as vendas cadastradas',new:'Informe os dados da nova venda',invoices:'Controle e acompanhamento das notas fiscais',advances:'Controle de adiantamentos',settings:''})[t]||'';if(t==='sales')loadSales(false);if(t==='invoices')loadInvoiceControl(false);if(t==='home')loadHome(false);if(t==='settings'){document.querySelectorAll('.settings-section').forEach(x=>x.classList.add('hidden'));$('.settings-home').classList.remove('hidden');loadSettings(false)}}
async function boot(){try{const {data}=await supabaseClient.auth.getSession();if(data.session){const s=await api('session');await enterApplication(s.administrator.name)}}catch(e){console.error(e);await supabaseClient.auth.signOut()}}
function showAppLoading(message='Preparando seu painel financeiro...',done=0,total=11,error=false){const overlay=$('#appLoading');if(!overlay)return;overlay.classList.remove('hidden');if(!error)$('#appLoadingRetry').classList.add('hidden');$('#appLoadingMessage').textContent=message;$('#appLoadingCount').textContent=error?'':done+' de '+total+' etapas concluídas';$('#appLoadingBar').style.width=(error?100:Math.round(done/total*100))+'%';$('#appLoadingError').classList.toggle('hidden',!error)}
function hideAppLoading(){$('#appLoading')?.classList.add('hidden')}
async function enterApplication(adminName){$('#login').classList.add('hidden');$('#app').classList.remove('hidden');$('#userbar').classList.remove('hidden');$('#adminName').textContent=adminName;showAppLoading();try{await preloadApplicationData();showMainMenu();await Promise.all([loadHome(false),loadSales(false),loadInvoiceControl(false),loadCatalog(false),loadAdmins(false),loadAudit(false)]);hideAppLoading()}catch(error){console.error(error);showAppLoading('Não foi possível carregar todos os dados. Verifique sua conexão e tente novamente.',0,11,true);$('#appLoadingRetry').classList.remove('hidden');$('#appLoadingRetry').onclick=()=>enterApplication(adminName)}}
async function preloadApplicationData(){const tasks=[['Cadastros e imobiliárias',async()=>{lookups=await api('lookups');lookupsLoaded=true;renderLookups()}],['Configurações',async()=>{const r=await api('settings.get');settingsCache=r.settings||{};settingsLoaded=true;renderSettingsData()}],['Vendas e notas fiscais',async()=>{sales=await api('sales.list');salesLoaded=true}],['Indicadores financeiros',async()=>{const [recent,summary]=await Promise.all([api('sales.recent'),api('summary')]);homeData={recent,summary}}],...['brokerages','brokers','builders','developments','invoice_categories'].map(type=>['Cadastro: '+type,async()=>{catalogCache[type]=await api('catalog.list',{type});catalogLoaded[type]=true}]),['Administradores',async()=>{adminCache.data=await api('admins.list');adminCache.loaded=true}],['Auditoria',async()=>{auditCache.data=await api('audit.list');auditCache.loaded=true}]];let done=0;await Promise.all(tasks.map(async([label,run])=>{await run();done++;showAppLoading('Carregando '+label+'...',done,tasks.length)}));showAppLoading('Organizando as telas...',tasks.length,tasks.length)}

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
f.elements.gvv.value=s.gvv??'';f.elements.commissionRate.value=s.commission_rate??'';f.elements.grossCommissionOverride.value=s.gross_commission_override??'';f.elements.expectedTaxRate.value=s.expected_tax_rate??0;
$('#saleFormTitle').textContent='Editar venda';$('#saleSubmitButton').textContent='Salvar alterações';$('#cancelSaleEdit').classList.remove('hidden');$('#saleMessage').textContent='Editando venda #'+s.id;showTab('new')}
function cancelSaleEdit(){const f=$('#saleForm');f.reset();delete f.dataset.editId;$('#saleFormTitle').textContent='Cadastro de venda';$('#saleSubmitButton').textContent='Salvar venda';$('#cancelSaleEdit').classList.add('hidden');$('#saleMessage').textContent='';saleEditMode=false;$('#toggleSaleEdit').textContent='Editar';$('#salesTable').classList.remove('editing-sales');showTab('sales')}

const invoiceStatusLabels={aguardando_pedido:'Aguardando pedido',aguardando_emissao:'Aguardando emissão',aguardando_pagamento:'Aguardando pagamento',aguardando_repasse:'Aguardando repasse',finalizado:'Finalizado'};
function payoutButton(inv,recipient,label){
 const done=!!inv[{broker:'brokerPaidAt',agency:'agencyPaidAt',manager:'managerPaidAt',director:'directorPaidAt'}[recipient]];
 return '<button type="button" class="'+(done?'secondary':'')+'" '+(done?'disabled':'')+' onclick="markInvoicePayout('+inv.id+',\''+recipient+'\')">'+(done?'✓ ':'')+label+(done?' · realizado':' · confirmar')+'</button>';
}
function invoiceCard(s,slot){
 const inv=s.invoices.find(i=>Number(i.slot)===slot);
 if(!inv)return '<div class="invoice-card"><h3>Nota fiscal '+slot+'</h3><p class="muted">Ainda não cadastrada.</p><button onclick="createInvoice('+s.id+','+slot+')">Adicionar nota '+slot+'</button></div>';
 const disabled=inv.paid?'disabled':'', date=inv.date?String(inv.date).slice(0,10):'', gross=inv.gross??'', tax=inv.taxRate??'', net=inv.net==null?'—':money(inv.net);
 const statusOrder=['aguardando_pedido','aguardando_emissao','aguardando_pagamento'];
 const currentIndex=statusOrder.indexOf(inv.status);
 const statusOptions=inv.paid?[[inv.status,invoiceStatusLabels[inv.status]]]:Object.entries(invoiceStatusLabels).filter(([k])=>statusOrder.indexOf(k)>=currentIndex&&statusOrder.indexOf(k)<=Math.min(currentIndex+1,2));
 let payouts='';
 if(inv.paid){
  payouts='<div class="invoice-payouts"><h4>Confirmação dos repasses</h4><div class="form-actions">'+
   payoutButton(inv,'broker','Corretor')+
   (s.agency_broker_id?payoutButton(inv,'agency','Agenciador'):'')+
   payoutButton(inv,'manager','Gerente')+
   payoutButton(inv,'director','Diretor')+
   '</div></div>';
 }
 return '<div class="invoice-card" id="invoice-card-'+inv.id+'"><h3>Nota fiscal '+slot+' · <span class="status">'+(invoiceStatusLabels[inv.status]||'Aguardando pedido')+'</span></h3><form onsubmit="saveInvoice(event,'+inv.id+')"><div class="grid">'+
 '<div class="field"><label>Status</label><select name="status" '+disabled+' onchange="toggleInvoiceFields(this)">'+statusOptions.map(([k,v])=>'<option value="'+k+'" '+(inv.status===k?'selected':'')+'>'+v+'</option>').join('')+'</select></div>'+
 '<div class="invoice-emission-fields '+(inv.status==='aguardando_pagamento'?'':'hidden')+'"><div class="grid">'+
 '<div class="field"><label>Data NF</label><input name="date" type="date" value="'+date+'" '+disabled+'></div>'+
 '<div class="field"><label>Nº NF</label><input name="number" value="'+esc(inv.number||'')+'" '+disabled+'></div>'+
 '<div class="field"><label>Valor NF (R$)</label><input name="gross" type="number" min="0" step=".01" value="'+gross+'" '+disabled+'></div>'+
 '<div class="field"><label>Imposto NF (%)</label><input name="taxRate" type="number" min="0" max="100" step=".0001" value="'+tax+'" '+disabled+'></div>'+
 '<div class="field"><label>Valor NF líquido</label><div class="invoice-net">'+net+'</div></div></div></div>'+
 (inv.paid?'<p class="status">Recebida em '+formatDate(inv.receivedAt)+'</p>':'<div class="form-actions"><button type="submit">Salvar nota</button>'+(slot===1?'<span class="muted">Nota obrigatória da venda</span>':'<button type="button" class="invoice-delete-button" onclick="deleteInvoice('+inv.id+','+slot+')">Excluir nota</button>')+'</div>')+'</form>'+
 (!inv.paid&&inv.status==='aguardando_pagamento'&&inv.date&&inv.number&&inv.gross!=null&&inv.taxRate!=null?'<form class="form-actions" onsubmit="markInvoicePaid(event,'+inv.id+')"><div class="field"><label>Data de recebimento</label><input name="receivedAt" type="date"></div><button type="submit" class="confirm-payment-button">Confirmar pagamento da construtora</button></form>':'')+
 payouts+'</div>';
}
function toggleInvoiceFields(select){const form=select?.closest('form');const fields=form?.querySelector('.invoice-emission-fields');if(fields)fields.classList.toggle('hidden',select.value!=='aguardando_pagamento');}
async function createInvoice(saleId,slot){try{await api('invoices.create',{saleId,slot});invoiceFocus={saleId};await Promise.all([loadInvoiceControl(),loadSales()])}catch(e){alert(e.message)}}
async function saveInvoice(event,id){event.preventDefault();const f=Object.fromEntries(new FormData(event.target));try{await api('invoices.update',{invoiceId:id,invoice:f});await loadSales()}catch(e){alert(e.message)}}
async function deleteInvoice(id,slot){if(!confirm('Excluir permanentemente a nota fiscal '+slot+'? Esta ação não poderá ser desfeita.'))return;try{const card=document.getElementById('invoice-card-'+id);const salePanel=card?.closest('.invoice-sale-accordion');const saleId=salePanel?Number(salePanel.id.replace('invoice-sale-','')):null;await api('invoices.delete',{invoiceId:id});if(saleId)invoiceFocus={saleId};await Promise.all([loadInvoiceControl(),loadSales(),loadHome()])}catch(e){alert(e.message)}}
async function markInvoicePaid(event,id){event.preventDefault();const input=event.target.elements.receivedAt;const f=Object.fromEntries(new FormData(event.target));if(!f.receivedAt){const now=new Date();f.receivedAt=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');input.value=f.receivedAt}if(!confirm('Confirmar que esta nota foi recebida e marcar como paga?'))return;try{await api('invoices.markPaid',{invoiceId:id,receivedAt:f.receivedAt});await loadSales();await loadHome()}catch(e){alert(e.message)}}
async function markInvoicePayout(id,recipient){const labels={broker:'corretor',agency:'agenciador',manager:'gerente',director:'diretor'};if(!confirm('Confirmar que o repasse ao '+labels[recipient]+' foi realizado?'))return;try{await api('invoices.markPayout',{invoiceId:id,recipient});await loadSales();await loadInvoiceControl();await loadHome()}catch(e){alert(e.message)}}
async function setCefSigned(id,checked){try{await api('sales.setCefSigned',{saleId:id,cefSigned:checked});const s=sales.find(x=>Number(x.id)===Number(id));if(s)s.cef_signed=checked}catch(e){alert(e.message);await loadSales()}}
let saleDeleteTarget=null;
function openSaleDelete(id,event){if(event)event.stopPropagation();const s=sales.find(x=>Number(x.id)===Number(id));if(!s)return;saleDeleteTarget=Number(id);$('#deleteSaleInfo').textContent='Você está prestes a excluir permanentemente a venda de '+s.client_name+'. As notas fiscais vinculadas também serão excluídas.';$('#deleteSalePassword').value='';$('#deleteSaleError').textContent='';$('#deleteSaleModal').classList.remove('hidden');$('#deleteSalePassword').focus()}
function closeSaleDelete(){saleDeleteTarget=null;$('#deleteSaleModal').classList.add('hidden');$('#deleteSalePassword').value='';$('#deleteSaleError').textContent=''}
async function confirmSaleDelete(event){event.preventDefault();if(!saleDeleteTarget)return;const password=$('#deleteSalePassword').value;const button=$('#deleteSaleConfirm');button.disabled=true;$('#deleteSaleError').textContent='Verificando senha e excluindo venda...';try{await api('sales.delete',{saleId:saleDeleteTarget,password});closeSaleDelete();saleEditMode=false;$('#toggleSaleEdit').textContent='Editar';$('#salesTable').classList.remove('editing-sales');await loadSales();alert('Venda excluída com sucesso.')}catch(e){$('#deleteSaleError').textContent=e.message}finally{button.disabled=false}}
let saleEditMode=false;function toggleSaleEditMode(){saleEditMode=!saleEditMode;$('#toggleSaleEdit').textContent=saleEditMode?'Cancelar edição':'Editar';$('#salesTable').classList.toggle('editing-sales',saleEditMode)}

let salesBrokerageFilter='all';
function setSalesBrokerageFilter(id){salesBrokerageFilter=String(id);loadSales(false)}
function renderSalesBrokerageFilters(){const wrap=$('#salesBrokerageFilters');if(!wrap)return;const buttons=[{id:'all',name:'Todos'},...lookups.brokerages.filter(item=>String(item.name||'').trim().toLocaleLowerCase('pt-BR')!=='sem agenciador').map(item=>({id:String(item.id),name:item.name}))];wrap.innerHTML=buttons.map(item=>'<button type="button" class="'+(salesBrokerageFilter===String(item.id)?'':'secondary')+'" onclick="setSalesBrokerageFilter(\''+esc(item.id)+'\')">'+esc(item.name)+'</button>').join('')}function renderSalesBuilderFilter(){const select=$('#salesBuilderFilter');if(!select)return;const selected=select.value||'all';select.innerHTML='<option value="all">Todas</option>'+lookups.builders.map(item=>'<option value="'+item.id+'">'+esc(item.name)+'</option>').join('');select.value=selected==='all'||lookups.builders.some(item=>String(item.id)===selected)?selected:'all'}
function renderSalesBrokerFilter(){const select=$('#salesBrokerFilter');if(!select)return;let selected=select.value||'all';const available=salesBrokerageFilter==='all'?lookups.brokers:lookups.brokers.filter(item=>String(item.brokerage_id)===salesBrokerageFilter);if(selected!=='all'&&!available.some(item=>String(item.id)===selected))selected='all';select.innerHTML='<option value="all">Todos</option>'+available.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR')).map(item=>'<option value="'+item.id+'">'+esc(item.name)+'</option>').join('');select.value=selected}
async function loadSales(force=true){if(force||!salesLoaded){sales=await api('sales.list');salesLoaded=true}renderSalesBrokerageFilters();renderSalesBuilderFilter();renderSalesBrokerFilter();const dateFrom=$('#salesDateFrom')?.value||'';const dateTo=$('#salesDateTo')?.value||'';const builderFilter=$('#salesBuilderFilter')?.value||'all';const brokerFilter=$('#salesBrokerFilter')?.value||'all';const visibleSales=sales.filter(item=>(salesBrokerageFilter==='all'||String(item.brokerage_id)===salesBrokerageFilter)&&(!dateFrom||String(item.signature_date||'').slice(0,10)>=dateFrom)&&(!dateTo||String(item.signature_date||'').slice(0,10)<=dateTo)&&(builderFilter==='all'||String(item.builder_id)===builderFilter)&&(brokerFilter==='all'||String(item.broker_id)===brokerFilter));$('#salesTable').innerHTML='<table><thead><tr><th>Assinatura</th><th>Imobiliária</th><th>Corretor</th><th>Agenciador</th><th>Cliente</th><th>Construtora</th><th>Empreendimento</th><th>Assinado CEF?</th><th>VGV</th><th>Comissão bruta</th><th>Notas fiscais</th><th class="sale-delete-cell">Excluir</th></tr></thead><tbody>'+visibleSales.map(s=>{const gross=s.gross_commission_override??Number(s.gvv)*Number(s.commission_rate)/100;return '<tr data-sale-id="'+s.id+'"><td>'+formatDate(s.signature_date)+'</td><td>'+esc(s.brokerage_name)+'</td><td>'+esc(s.broker_name||'—')+'</td><td>'+esc(s.agency_broker_name||'—')+'</td><td>'+esc(s.client_name)+'</td><td>'+esc(s.builder_name||'—')+'</td><td>'+esc(s.development)+'</td><td>'+'<input type="checkbox" aria-label="Assinado CEF" '+(s.cef_signed?'checked':'')+' onchange="setCefSigned('+s.id+',this.checked)">'+'</td><td>'+money(s.gvv)+'</td><td>'+money(gross)+'</td><td class="sales-invoice-links">'+(((s.invoices||[]).filter(i=>i.number).length)?(s.invoices||[]).filter(i=>i.number).map(i=>'<button type="button" class="invoice-number-link" onclick="openInvoicePanel('+s.id+','+i.id+')" title="Abrir nota fiscal '+esc(i.number)+'">NF '+esc(i.number)+'</button>').join(' <span class="muted">e</span> '):'<button type="button" class="invoice-manage-link" onclick="openInvoicePanel('+s.id+')">Aguardando pedido</button>')+'</td><td class="sale-delete-cell"><button type="button" class="sale-delete-button" title="Excluir venda" aria-label="Excluir venda" onclick="openSaleDelete('+s.id+',event)">🗑</button></td></tr>'}).join('')+'</tbody></table>';$('#salesTable').querySelectorAll('tbody tr').forEach(row=>row.addEventListener('click',e=>{if(!saleEditMode||e.target.closest('input,button,details,summary,a,select'))return;editSale(Number(row.dataset.saleId))}));$('#recent').innerHTML=sales.slice(0,5).map(s=>'<p>'+esc(s.client_name)+' <span class="muted">· '+esc(s.brokerage_name)+' · '+money(s.gvv)+'</span></p>').join('')||'Nenhuma venda cadastrada.'}
let invoiceFocus=null;
let invoiceBrokerageFilter='all';
function setInvoiceBrokerageFilter(id){invoiceBrokerageFilter=String(id);loadInvoiceControl(false)}
function renderInvoiceFilters(){
 const wrap=$('#invoiceBrokerageFilters');
 if(wrap){const buttons=[{id:'all',name:'Todos'},...lookups.brokerages.filter(item=>String(item.name||'').trim().toLocaleLowerCase('pt-BR')!=='sem agenciador').map(item=>({id:String(item.id),name:item.name}))];wrap.innerHTML=buttons.map(item=>'<button type="button" class="'+(invoiceBrokerageFilter===String(item.id)?'':'secondary')+'" onclick="setInvoiceBrokerageFilter(\''+esc(item.id)+'\')">'+esc(item.name)+'</button>').join('')}
 const builder=$('#invoiceBuilderFilter');
 if(builder){const selected=builder.value||'all';builder.innerHTML='<option value="all">Todas</option>'+lookups.builders.map(item=>'<option value="'+item.id+'">'+esc(item.name)+'</option>').join('');builder.value=selected==='all'||lookups.builders.some(item=>String(item.id)===selected)?selected:'all'}
 const broker=$('#invoiceBrokerFilter');
 if(broker){let selected=broker.value||'all';const available=invoiceBrokerageFilter==='all'?lookups.brokers:lookups.brokers.filter(item=>String(item.brokerage_id)===invoiceBrokerageFilter);if(selected!=='all'&&!available.some(item=>String(item.id)===selected))selected='all';broker.innerHTML='<option value="all">Todos</option>'+available.slice().sort((a,b)=>String(a.name).localeCompare(String(b.name),'pt-BR')).map(item=>'<option value="'+item.id+'">'+esc(item.name)+'</option>').join('');broker.value=selected}
}
function openInvoicePanel(saleId,invoiceId=null){invoiceFocus={saleId:Number(saleId),invoiceId:invoiceId?Number(invoiceId):null};showTab('invoices')}
async function loadInvoiceControl(force=true){try{
 const focus=invoiceFocus;
 if(force||!salesLoaded){sales=await api('sales.list');salesLoaded=true}
 renderInvoiceFilters();
 const dateFrom=$('#invoiceDateFrom')?.value||'',dateTo=$('#invoiceDateTo')?.value||'';
 const builderFilter=$('#invoiceBuilderFilter')?.value||'all',brokerFilter=$('#invoiceBrokerFilter')?.value||'all';
 const rows=sales.filter(s=>(invoiceBrokerageFilter==='all'||String(s.brokerage_id)===invoiceBrokerageFilter)&&(!dateFrom||String(s.signature_date||'').slice(0,10)>=dateFrom)&&(!dateTo||String(s.signature_date||'').slice(0,10)<=dateTo)&&(builderFilter==='all'||String(s.builder_id)===builderFilter)&&(brokerFilter==='all'||String(s.broker_id)===brokerFilter));
 const sortMode=$('#invoiceSortOrder')?.value||'sales';
 const dateValue=v=>v?String(v).slice(0,10):'';
 const all=rows.flatMap(s=>(s.invoices||[]).map(i=>({...i,sale:s})));
 const count=status=>all.filter(i=>i.status===status).length;
 $('#invoiceSummary').innerHTML=[['Aguardando pedido',count('aguardando_pedido')],['Aguardando emissão',count('aguardando_emissao')],['Aguardando pagamento',count('aguardando_pagamento')],['Aguardando repasse',count('aguardando_repasse')],['Finalizado',count('finalizado')]].map(([a,b])=>'<div class="card"><small>'+a+'</small><b>'+b+'</b></div>').join('');
 if(sortMode==='invoices'){
  const issued=all.filter(i=>i.number||i.date).sort((a,b)=>dateValue(b.date).localeCompare(dateValue(a.date))||String(b.number||'').localeCompare(String(a.number||''),'pt-BR',{numeric:true})||Number(b.id)-Number(a.id));
  $('#invoiceControlList').classList.add('invoice-issued-list');
  $('#invoiceControlList').innerHTML=issued.map(i=>{const s=i.sale,slot=Number(i.slot),expanded=!!(focus&&focus.invoiceId&&Number(focus.invoiceId)===Number(i.id)),label=invoiceStatusLabels[i.status]||'Aguardando pedido';let card=invoiceCard(s,slot).replace('id="invoice-card-'+i.id+'"','id="issued-invoice-'+i.id+'"');card=card.replace('<h3>Nota fiscal '+slot+' ·','<h3>Nota fiscal '+slot+' · Nº '+esc(i.number||'Não informado')+' ·');return '<details class="panel invoice-issued-row" id="issued-invoice-row-'+i.id+'" '+(expanded?'open':'')+'><summary class="invoice-sale-summary"><div class="invoice-sale-heading"><div><h2>Nota fiscal '+slot+' · Nº '+esc(i.number||'Não informado')+'</h2><span class="muted">'+esc(s.client_name)+' · '+esc(s.brokerage_name)+' · '+esc(s.builder_name||'Construtora não informada')+' · Emissão: '+(i.date?formatDate(i.date):'Data não informada')+'</span></div><span class="invoice-sale-meta"><span class="status">'+esc(label)+'</span><span class="invoice-sale-chevron">⌄</span></span></div></summary><div class="invoice-issued-content">'+card+'</div></details>'}).join('')||'<p class="muted">Nenhuma nota emitida encontrada.</p>';
 }else{
  $('#invoiceControlList').classList.remove('invoice-issued-list');
  rows.sort((a,b)=>dateValue(b.signature_date).localeCompare(dateValue(a.signature_date)));
  $('#invoiceControlList').innerHTML=rows.map(s=>{const expanded=focus&&Number(focus.saleId)===Number(s.id);return '<details class="panel invoice-sale-accordion" id="invoice-sale-'+s.id+'" style="margin:12px 0" '+(expanded?'open':'')+'><summary class="invoice-sale-summary"><div class="invoice-sale-heading"><div><h2>'+esc(s.client_name)+'</h2><span class="muted">'+esc(s.brokerage_name)+' · '+esc(s.builder_name||'Construtora não informada')+' · '+esc(s.development)+'</span></div><span class="invoice-sale-meta"><span class="status">'+(s.invoices||[]).length+'/2 notas cadastradas</span><span class="invoice-sale-chevron">⌄</span></span></div></summary><div class="invoice-slot-grid" style="display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:14px!important;align-items:start!important;width:100%!important;box-sizing:border-box!important"><div class="invoice-slot-cell" style="grid-column:1!important;grid-row:1!important;width:100%!important;min-width:0!important;max-width:none!important" data-invoice-slot="1">'+invoiceCard(s,1)+'</div><div class="invoice-slot-cell" style="grid-column:2!important;grid-row:1!important;width:100%!important;min-width:0!important;max-width:none!important" data-invoice-slot="2">'+invoiceCard(s,2)+'</div></div></details>'}).join('')||'<p class="muted">Nenhuma venda cadastrada.</p>';
 }
 if(focus){const target=sortMode==='invoices'&&focus.invoiceId?document.getElementById('issued-invoice-'+focus.invoiceId):focus.invoiceId?document.getElementById('invoice-card-'+focus.invoiceId):document.getElementById('invoice-sale-'+focus.saleId);if(target){target.scrollIntoView({behavior:'smooth',block:'center'});target.classList.add('invoice-focus-highlight')}invoiceFocus=null}
 }catch(e){$('#invoiceControlList').textContent=e.message}}
function renderHomeBrokerageFilters(){const wrap=$('#homeBrokerageFilters');if(!wrap)return;const items=[{id:'all',name:'Todos'},...lookups.brokerages.filter(item=>String(item.name||'').trim().toLocaleLowerCase('pt-BR')!=='sem agenciador').map(item=>({id:String(item.id),name:item.name}))];wrap.innerHTML=items.map(item=>'<button type="button" class="'+(homeBrokerageFilter===String(item.id)?'':'secondary')+'" onclick="setHomeBrokerageFilter(\''+esc(item.id)+'\')">'+esc(item.name)+'</button>').join('')}
function setHomeBrokerageFilter(id){homeBrokerageFilter=String(id);loadHome(false)}
function renderHomeBuilderAndBrokerFilters(){const builder=$('#homeBuilderFilter'),broker=$('#homeBrokerFilter');if(builder){const selected=builder.value||'all';builder.innerHTML='<option value="all">Todas</option>'+lookups.builders.map(item=>'<option value="'+item.id+'">'+esc(item.name)+'</option>').join('');builder.value=selected==='all'||lookups.builders.some(item=>String(item.id)===selected)?selected:'all'}if(broker){const selected=broker.value||'all';const brokerageIds=homeBrokerageFilter==='all'?null:[homeBrokerageFilter];const options=lookups.brokers.filter(item=>!brokerageIds||String(item.brokerage_id)===homeBrokerageFilter);broker.innerHTML='<option value="all">Todos</option>'+options.map(item=>'<option value="'+item.id+'">'+esc(item.name)+'</option>').join('');broker.value=options.some(item=>String(item.id)===selected)?selected:'all'}}
async function loadHome(force=true){try{if(force||!salesLoaded){sales=await api('sales.list');salesLoaded=true}renderHomeBrokerageFilters();renderHomeBuilderAndBrokerFilters();const dateFrom=$('#homeDateFrom')?.value||'',dateTo=$('#homeDateTo')?.value||'',builderFilter=$('#homeBuilderFilter')?.value||'all',brokerFilter=$('#homeBrokerFilter')?.value||'all';const filtered=sales.filter(s=>(homeBrokerageFilter==='all'||String(s.brokerage_id)===homeBrokerageFilter)&&(!dateFrom||String(s.signature_date||'').slice(0,10)>=dateFrom)&&(!dateTo||String(s.signature_date||'').slice(0,10)<=dateTo)&&(builderFilter==='all'||String(s.builder_id)===builderFilter)&&(brokerFilter==='all'||String(s.broker_id)===brokerFilter));const invoices=filtered.flatMap(s=>(s.invoices||[]));const gross=filtered.reduce((sum,s)=>sum+Number(s.gross_commission_override??(Number(s.gvv||0)*Number(s.commission_rate||0)/100)),0);const net=filtered.reduce((sum,s)=>sum+Number(s.gross_commission_override??(Number(s.gvv||0)*Number(s.commission_rate||0)/100))*(1-Number(s.expected_tax_rate||0)/100),0);const paid=invoices.filter(i=>i.paid);const pending=invoices.filter(i=>!i.paid&&i.date);const summary={sales_count:filtered.length,gross_expected:gross,net_expected:net,paid_gross:paid.reduce((sum,i)=>sum+Number(i.gross||0),0),paid_net:paid.reduce((sum,i)=>sum+Number(i.net||0),0),pending_invoices:pending.length};const items=[['Vendas cadastradas',summary.sales_count],['Comissão bruta prevista',money(summary.gross_expected)],['Comissão líquida prevista',money(summary.net_expected)],['Notas aguardando pagamento',summary.pending_invoices],['Total bruto recebido',money(summary.paid_gross)],['Total líquido recebido',money(summary.paid_net)]];$('#summary').innerHTML=items.map(([a,b])=>'<div class="card"><small>'+a+'</small><b>'+b+'</b></div>').join('');$('#recent').innerHTML=filtered.slice(0,5).map(s=>'<p>'+esc(s.client_name)+' <span class="muted">· '+esc(s.brokerage_name)+' · '+money(s.gvv)+'</span></p>').join('')||'Nenhuma venda encontrada para os filtros selecionados.'}catch(e){$('#recent').textContent=e.message;console.error(e)}}
let inactivityTimer=null;function startSessionTimeout(){if(inactivityTimer)clearTimeout(inactivityTimer);const minutes=Math.max(5,Math.min(1440,Number(settingsCache.session_timeout_minutes)||60));const reset=()=>{if(inactivityTimer)clearTimeout(inactivityTimer);inactivityTimer=setTimeout(async()=>{await supabaseClient.auth.signOut();alert('Sua sessão foi encerrada por inatividade. Entre novamente.');location.reload()},minutes*60000)};['click','keydown','mousemove','scroll','touchstart'].forEach(ev=>document.addEventListener(ev,reset,{passive:true}));reset()}
function showSettingsHome(){document.querySelectorAll('.settings-section').forEach(x=>x.classList.add('hidden'));$('.settings-home').classList.remove('hidden');$('#pageTitle').textContent='Configurações';$('#pageSubtitle').textContent='';$('#backButton').classList.add('hidden')}
function showSettingsSection(name){$('.settings-home').classList.add('hidden');document.querySelectorAll('.settings-section').forEach(x=>x.classList.add('hidden'));$('#settings-'+name).classList.remove('hidden');$('#pageTitle').textContent=({catalogs:'Cadastros básicos',finance:'Regras financeiras',invoices:'Notas fiscais',branding:'Personalização',reports:'Relatórios',security:'Segurança e auditoria'})[name]||'Configurações';$('#pageSubtitle').textContent='';$('#backButton').classList.remove('hidden');$('#backButton').onclick=showSettingsHome;if(name==='catalogs')loadCatalog(false);if(name==='security')loadAudit(false)}
function applyBranding(){const root=document.documentElement;if(settingsCache.brand_primary_color)root.style.setProperty('--gold',settingsCache.brand_primary_color);if(settingsCache.brand_secondary_color)root.style.setProperty('--bg',settingsCache.brand_secondary_color);if(settingsCache.system_name)document.title=settingsCache.system_name+' | Kerber Imóveis';}
function setFormValues(id,keys,defaults={}){const f=$('#'+id);keys.forEach(k=>{let v=settingsCache[k];if(v===undefined)v=defaults[k]??'';if(Array.isArray(v)||typeof v==='object'&&v!==null)v=JSON.stringify(v);if(typeof v==='boolean')v=String(v);if(f.elements[k])f.elements[k].value=v})}
function renderSettingsData(){setFormValues('financeSettings',['default_tax_rate','decimal_places','rounding_mode'],{default_tax_rate:0,decimal_places:2,rounding_mode:'half_up'});setFormValues('invoiceSettings',['invoice_required_fields','invoice_followup_days','invoice_notifications','invoice_categories_notes'],{invoice_required_fields:'Data NF, Número NF, Valor NF, Imposto NF',invoice_followup_days:7,invoice_notifications:false});setFormValues('brandingSettings',['system_name','logo_url','brand_primary_color','brand_secondary_color','pdf_header','pdf_footer'],{system_name:'Kerber Controle Financeiro',brand_primary_color:'#c9a34a',brand_secondary_color:'#171717',pdf_header:'Kerber Imóveis'});setFormValues('reportSettings',['pdf_fields','report_default_filters','report_brokerages','report_export_format','report_default_period'],{pdf_fields:['cliente','imobiliaria','vgv'],report_default_filters:{},report_brokerages:[],report_export_format:'pdf',report_default_period:'month'});setFormValues('securitySettings',['session_timeout_minutes'],{session_timeout_minutes:60});$('#expectedTaxRate').value=settingsCache.default_tax_rate??0;startSessionTimeout();applyBranding()}
async function loadSettings(force=true){try{if(force||!settingsLoaded){const r=await api('settings.get');settingsCache=r.settings||{};settingsLoaded=true}renderSettingsData()}catch(e){console.error(e)}}
async function saveSettings(event,keys,msgId){event.preventDefault();const f=event.currentTarget,values={};keys.forEach(k=>{let v=f.elements[k].value;if(['default_tax_rate','invoice_followup_days','session_timeout_minutes','decimal_places'].includes(k))v=Number(v);if(k==='invoice_notifications')v=v==='true';if(['pdf_fields','report_default_filters','report_brokerages'].includes(k)){try{v=JSON.parse(v||'{}')}catch(e){throw new Error('JSON inválido no campo '+k)}}values[k]=v});try{await api('settings.update',{settings:values});Object.assign(settingsCache,values);$('#'+msgId).textContent='Configurações salvas com sucesso.';if(values.default_tax_rate!==undefined)$('#expectedTaxRate').value=values.default_tax_rate}catch(e){$('#'+msgId).textContent=e.message}}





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
 wrap.innerHTML=buttons.map(item=>'<button type="button" class="'+(catalogBrokerageFilter===String(item.id)?'':'secondary')+'" onclick="setCatalogBrokerageFilter(\''+esc(item.id)+'\')">'+esc(item.name)+'</button>').join('');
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
  bindEvent('#brokerage', 'change', fillBrokers);
  bindEvent('#builder', 'change', () => {
    const option = $('#builder').selectedOptions[0];
    const rate = option?.dataset.rate;
    if (rate !== undefined && rate !== '') $('#saleForm').elements.commissionRate.value = rate;
  });
  bindEvent('#saleForm', 'submit', async e => {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries(new FormData(form));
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
      if (!id) showTab('sales');
    } catch (err) {
      $('#saleMessage').textContent = err.message;
    }
  });
  bindEvent('#financeSettings', 'submit', e => saveSettings(e, ['default_tax_rate','decimal_places','rounding_mode'], 'financeMessage'));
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

