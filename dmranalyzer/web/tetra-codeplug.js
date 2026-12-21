/* SPDX-License-Identifier: MIT
 * Copyright (c) 2026 ArkaNet
 * M17Forge memory-format adapter, independently implemented from the documented
 * native record layout. No voice-codec tables or firmware code are bundled.
 */
(function(root){
'use strict';
const LIMITS=Object.freeze({memories:16,groups:32,nameBytes:12,firstKey:0x1E10});
const te=new TextEncoder(),td=new TextDecoder('utf-8',{fatal:true});
const fail=s=>{throw Error(s);};
const size=s=>te.encode(String(s)).length;
function shortName(value,max=LIMITS.nameBytes){let s=String(value);while(size(s)>max)s=Array.from(s).slice(0,-1).join('');return s;}
function groups(value){
  const out=[];
  for(const raw of Array.isArray(value)?value:String(value??'').split(/[\s,;]+/).filter(Boolean)){
    const s=String(raw),n=Number(s);
    if(!/^\d+$/.test(s)||!Number.isInteger(n)||n<1||n>0xFFFFFF)fail('Gruppi TETRA: usa SSI numerici da 1 a 16777215.');
    if(!out.includes(n))out.push(n);
  }
  if(out.length>LIMITS.groups)fail('Massimo 32 gruppi per memoria: nessun troncamento automatico.');
  return out;
}
function validate(m){
  if(!m||typeof m.name!=='string'||!m.name.trim()||size(m.name)>LIMITS.nameBytes||/[\x00-\x1f\x7f]/.test(m.name))fail('Nome memoria: da 1 a 12 byte UTF-8, senza caratteri di controllo.');
  if(!Number.isInteger(m.hz)||m.hz<=0||m.hz>=1e9)fail('Frequenza RX non valida: usa Hz interi fra 1 e 999999999.');
  if(m.direct!==false)fail('Il rapporto descrive TETRA TMO: la memoria deve restare in modalità rete.');
  if(typeof m.filter!=='boolean'||typeof m.privateCalls!=='boolean')fail('Opzioni della memoria non valide.');
  const g=groups(m.groups);if(m.filter&&!g.length)fail('Il filtro gruppi richiede almeno un GSSI.');return g;
}
function record(m){
  const g=validate(m),data=new Uint8Array(19+g.length*3),v=new DataView(data.buffer);
  v.setUint8(0,1);v.setUint8(1,(m.filter?2:0)|(m.privateCalls?4:0));v.setUint32(2,m.hz,true);
  data.set(te.encode(m.name),6);data[18]=g.length;
  g.forEach((n,i)=>{for(let b=0;b<3;b++)data[19+i*3+b]=Math.floor(n/256**b)%256;});return data;
}
function readRecord(value){
  const data=Uint8Array.from(value);
  if(data.length<19||data[0]!==1||data[18]>32||data.length<19+3*data[18])return null;
  const v=new DataView(data.buffer),hz=v.getUint32(2,true);if(!hz)return null;
  let end=6;while(end<18&&data[end]!==0)end++;
  let name;try{name=td.decode(data.subarray(6,end));}catch{return null;}
  const g=[];for(let i=0;i<data[18];i++){const pos=19+i*3,n=data[pos]+256*data[pos+1]+65536*data[pos+2];if(n)g.push(n);}
  return {name,hz,direct:!!(data[1]&1),filter:!!(data[1]&2)&&g.length>0,privateCalls:!!(data[1]&4),groups:g};
}
function candidates(data){
  return data.networks.filter(n=>n.protocol==='TETRA').flatMap(net=>net.nodes.map(n=>({
    id:net.key+'|'+n.site_key,network:net.key,mcc:net.mcc,mnc:net.mnc,site_key:n.site_key,site:n.site,
    la:n.la,carrier:n.carrier,cc:n.cc,tag:n.tag,received:n.received,
    name:shortName('N'+net.mnc+(n.la==null?'C'+(n.carrier??'?'):'L'+n.la)),hz:n.freq_hz,
    direct:false,filter:false,privateCalls:false,
    groups:(net.census?.by_site?.[String(n.site)]||[]).filter(r=>r.kind==='talkgroup'&&r.classification==='tetra_gssi').map(r=>r.id).filter(n=>n>0&&n<0xFFFFFF),
    enabled:n.received&&n.la!==null,
  })));
}
function loadBase(filename,input){
  if(!/\.bin$/i.test(filename))fail('Per TETRA carica il BIN nativo salvato in M17Forge: il suo YAML attuale non conserva le memorie TETRA.');
  const base=root.DMRMerge.nativeSettings(input),occupied=base.entries.filter(e=>e.key>=LIMITS.firstKey&&e.key<LIMITS.firstKey+16);
  return {filename,bytes:base.bytes,occupied:occupied.length,free:16-occupied.length,used:base.used,max:base.max};
}
function assemble(data,selection,base=null,{allowPredicted=false}={}){
  const errors=[],warnings=[],audit={target:'M17Forge TETRA memories',reference:'3e383b9e04e423e4b1b18edf9c8d66117c0fd8e0',mode:'receive_only',added:[],warnings};
  try{
    if(!Array.isArray(selection)||!selection.length)fail('Seleziona almeno una memoria TETRA.');
    if(selection.length>16)fail('Massimo 16 memorie TETRA complessive nel codeplug.');
    const known=new Map(candidates(data).map(m=>[m.id,m])),ids=new Set(),settings=root.DMRMerge.nativeSettings(base?.bytes??null);
    const occupied=new Set(settings.entries.map(e=>e.key)),names=new Set();
    for(const e of settings.entries)if(e.key>=LIMITS.firstKey&&e.key<LIMITS.firstKey+16){const m=readRecord(e.value);if(m)names.add(m.name);}
    audit.before=settings.entries.filter(e=>e.key>=LIMITS.firstKey&&e.key<LIMITS.firstKey+16).length;
    if(audit.before+selection.length>16)fail('Slot TETRA insufficienti nella base: nessuna memoria preesistente viene sovrascritta.');
    const additions=[];
    for(const choice of selection){
      const original=known.get(choice.id);if(!original||ids.has(choice.id))fail('Memoria sconosciuta o selezione duplicata.');ids.add(choice.id);
      if(!original.received&&!allowPredicted)fail('La selezione include Neighbor previsti: abilita esplicitamente le frequenze da verificare.');
      const m={...original,...choice,direct:false};m.groups=validate(m);
      const wanted=m.name;let i=2;while(names.has(m.name)){const suffix='~'+i++;m.name=shortName(wanted,12-size(suffix))+suffix;}names.add(m.name);
      const key=Array.from({length:16},(_,i)=>LIMITS.firstKey+i).find(k=>!occupied.has(k));occupied.add(key);
      additions.push({key,value:record(m)});
      audit.added.push({slot:key-LIMITS.firstKey+1,network:original.network,mcc:original.mcc,mnc:original.mnc,la:original.la,carrier:original.carrier,cc:original.cc,
        acquired_hz:original.hz,acquired_tag:original.tag,name:m.name,hz:m.hz,groups:m.groups,filter:m.filter,privateCalls:m.privateCalls,
        manual_frequency:m.hz!==original.hz,name_adjusted:m.name!==wanted,source_cell:original.site_key});
    }
    const patched=root.DMRMerge.appendSettings(settings.bytes,additions);
    Object.assign(audit,{after:audit.before+additions.length,settings_used:patched.used,settings_max:patched.max,base_records_preserved:true});
    warnings.push('La memoria M17Forge conserva nome, RX, TMO e gruppi. MCC/MNC, LA, CC e Neighbor restano nel rapporto: il formato non offre un blocco di rete o una whitelist di siti. Il firmware segue la rete ricevuta e può cambiare cella.');
    warnings.push('GSSI e nomi sono metadati del logger/editabili. Non sono chiavi, ID propri o contatti DMR. Il firmware TETRA è in sola ricezione.');
    if(audit.added.some(m=>m.acquired_tag!=='R'))warnings.push('Incluse frequenze Neighbor previste [P]/[U]: verificarle prima dell’uso.');
    const frequencies=new Set();if(audit.added.some(m=>frequencies.has(m.hz)||!frequencies.add(m.hz)))warnings.push('Frequenze ripetute fra memorie: la memoria non vincola la ricezione alla LA o al MCC/MNC del rapporto.');
    return {ready:true,format:'bin',filename:base?'DMRAnalyzer_M17Forge_unito.bin':'DMRAnalyzer_M17Forge_TETRA.bin',bytes:patched.bytes,audit,errors,warnings};
  }catch(e){errors.push(e.message);return {ready:false,errors,warnings,audit};}
}
root.TetraCodeplug={LIMITS,candidates,groups,record,readRecord,loadBase,assemble};
})(globalThis);
