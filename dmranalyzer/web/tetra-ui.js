/* SPDX-License-Identifier: MIT
 * Copyright (c) 2026 ArkaNet */
(function(){
'use strict';
const data=REPORT.data,TC=globalThis.TetraCodeplug,$=id=>document.getElementById(id);
const panel=$('tetra-codeplug-panel'),list=TC.candidates(data);panel.hidden=!list.length;
if(!list.length)return;
let base=null,generation=0,baseReady=true;
const controls=new Map(),initial=(()=>{try{return JSON.parse($('tetra-state').textContent);}catch{return {};}})();
function n(tag,text,props={}){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;Object.assign(e,props);return e;}
function field(tag,props,label){const e=n(tag,undefined,props);e.setAttribute('aria-label',label);return e;}
const body=$('tetra-memories');body.replaceChildren();
for(const m of list){
  const row=n('tr'),saved=initial.rows?.[m.id]||{},selected=field('input',{type:'checkbox',checked:saved.enabled??m.enabled},'Usa '+m.id);
  const name=field('input',{type:'text',value:saved.name??m.name},'Nome memoria '+m.id);
  const rx=field('input',{type:'number',step:'0.000001',min:'0.000001',max:'999.999999',value:saved.rx??(m.hz?m.hz/1e6:'')},'RX MHz '+m.id);
  const filter=field('input',{type:'checkbox',checked:saved.filter??m.filter},'Solo gruppi marcati '+m.id);
  const priv=field('input',{type:'checkbox',checked:saved.privateCalls??false},'Chiamate private '+m.id);
  const groups=field('textarea',{rows:2,value:saved.groups??m.groups.join(' ')},'GSSI '+m.id);
  const label=m.network+' · LA '+(m.la??'?')+' · C '+(m.carrier??'?')+' · CC '+(m.cc??'?')+' ['+m.tag+']';
  for(const value of [selected,label,name,rx,groups,filter,priv]){const cell=n('td');if(value instanceof Node)cell.append(value);else cell.textContent=value;row.append(cell);}
  body.append(row);controls.set(m.id,{selected,name,rx,groups,filter,priv});
}
const wrap=body.closest('.scroll');wrap.classList.toggle('records-scroll',list.length>20);
$('tetra-predicted').checked=initial.allowPredicted===true;
function selection(){return [...controls].filter(([,c])=>c.selected.checked).map(([id,c])=>({id,name:c.name.value,hz:c.rx.value===''?null:Number((Number(c.rx.value)*1e6).toFixed(6)),groups:TC.groups(c.groups.value),filter:c.filter.checked,privateCalls:c.priv.checked}));}
function status(text,error=false){$('tetra-status').replaceChildren(n('p',text,{className:error?'error':''}));}
function preview(){
  try{
    if(!baseReady)throw Error('La base non è pronta o non è valida: carica un BIN valido oppure rimuovi esplicitamente la base.');
    const result=TC.assemble(data,selection(),base,{allowPredicted:$('tetra-predicted').checked});
    if(!result.ready){status(result.errors.join(' '),true);return result;}
    status('Codeplug TETRA pronto · '+result.audit.before+' memorie base + '+result.audit.added.length+' nuove = '+result.audit.after+' / 16 · area impostazioni '+result.audit.settings_used+' / '+result.audit.settings_max+' byte.');
    for(const w of result.warnings)$('tetra-status').append(n('p',w,{className:'form-note'}));return result;
  }catch(e){status(e.message,true);return {ready:false,errors:[e.message]};}
}
function clear(){generation++;base=null;baseReady=true;$('tetra-base-file').value='';$('tetra-base-status').textContent='Nessuna base: verrà creato un nuovo codeplug nativo con memorie TETRA. La base caricata resta solo nel browser.';status('');}
async function load(file){
  const request=++generation;base=null;baseReady=false;status('');
  if(!file){clear();return;}
  $('tetra-base-status').textContent='Lettura locale del BIN…';
  try{
    if(file.size>32*1024*1024)throw Error('La base supera 32 MiB.');
    const bytes=await file.arrayBuffer();if(request!==generation)return;
    base=TC.loadBase(file.name,bytes);baseReady=true;$('tetra-base-status').textContent=file.name+' · Base pronta · '+base.occupied+' memorie TETRA occupate · '+base.free+' libere · area impostazioni '+base.used+' / '+base.max+' byte.';
  }catch(e){if(request===generation)$('tetra-base-status').textContent='Base non caricata: '+e.message;}
}
$('tetra-base-file').onchange=()=>load($('tetra-base-file').files[0]);
// A BIN chosen in the existing merge panel is also available to this adapter.
$('cp-base-file').addEventListener('change',()=>load($('cp-base-file').files[0]));
$('cp-base-clear').addEventListener('click',clear);
$('tetra-base-clear').onclick=clear;$('tetra-preview').onclick=preview;
$('tetra-select-r').onclick=()=>{for(const m of list)controls.get(m.id).selected.checked=m.received&&m.la!==null;};
$('tetra-select-none').onclick=()=>{for(const c of controls.values())c.selected.checked=false;};
$('tetra-bin').onclick=()=>{const r=preview();if(r.ready)download(r.filename,[r.bytes],'application/octet-stream');};
$('tetra-bundle').onclick=async()=>{
  const r=preview();if(!r.ready)return;
  try{
    const extras={'TETRA_Verifica.json':JSON.stringify(r.audit,null,2),'TETRA_Struttura.json':JSON.stringify(data.networks.filter(n=>r.audit.added.some(m=>m.network===n.key)),null,2),
      'LEGGIMI_TETRA.txt':'Apri questo ZIP o il BIN con Open File nel Codeplug Editor M17Forge, scheda TETRA. Non usare Restore del flasher: non è un backup fisico.\nLe memorie sono TMO, in sola ricezione. Il codeplug non contiene firmware né tabelle vocali ETSI.\nSono preservati i byte esterni all’area KV e tutte le chiavi preesistenti. MCC/MNC, LA, CC e Neighbor sono nel rapporto: la memoria non dispone di campi per vincolarli.\n'};
    download('DMRAnalyzer_M17Forge_TETRA.zip',[await DMRMerge.bundle(r,extras)],'application/zip');
  }catch(e){status('Pacchetto non generato: '+e.message,true);}
};
globalThis.rememberTetra=()=>{
  const rows={};for(const [id,c] of controls)rows[id]={enabled:c.selected.checked,name:c.name.value,rx:c.rx.value,groups:c.groups.value,filter:c.filter.checked,privateCalls:c.priv.checked};
  $('tetra-state').textContent=JSON.stringify({rows,allowPredicted:$('tetra-predicted').checked}).replaceAll('<','\\u003c');
};
clear();
})();
