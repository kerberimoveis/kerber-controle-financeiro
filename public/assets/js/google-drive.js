async function driveRequest(action) {
 const {data:{session}}=await supabaseClient.auth.getSession();
 if(!session) throw Error('Entre novamente no sistema.');
 const res=await fetch('https://onspunarilnyylvjxacs.supabase.co/functions/v1/google-drive-oauth',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',apikey:'sb_publishable_ndBT9AvNuVgLMjCm_8S2ng_gEAG4cyV'},body:JSON.stringify({action})});
 const data=await res.json(); if(!res.ok)throw Error(data.error||'Falha na integração.'); return data;
}
async function loadDriveStatus(){
 const msg=document.getElementById('driveMessage');
 try{const data=await driveRequest('status');msg.textContent=data.connected?'Google Drive conectado.':'Google Drive não conectado.'; if(sessionStorage.getItem('driveResult')==='erro'){msg.textContent='Não foi possível conectar o Google Drive. Tente novamente.';sessionStorage.removeItem('driveResult');}}catch(e){msg.textContent=e.message;}
}
async function connectDrive(){
 const btn=document.getElementById('connectDriveButton'),msg=document.getElementById('driveMessage');
 btn.disabled=true;msg.textContent='Preparando conexão...';
 try{const data=await driveRequest('connect');window.location.assign(data.url);}catch(e){msg.textContent=e.message;btn.disabled=false;}
}
document.addEventListener('DOMContentLoaded',()=>{
 const result=new URLSearchParams(location.search).get('drive');
 if(result){sessionStorage.setItem('driveResult',result);const msg=document.getElementById('driveMessage');if(msg)msg.textContent=result==='conectado'?'Google Drive conectado com sucesso.':'Não foi possível conectar o Google Drive. Tente novamente.';
 const url=new URL(location.href);url.searchParams.delete('drive');history.replaceState(null,'',url);}
 document.getElementById('connectDriveButton')?.addEventListener('click',connectDrive);
 document.getElementById('driveMenuButton')?.addEventListener('click',loadDriveStatus);
});