/* DMRAnalyzer merge adapter. RadioFoundry codecs are MIT, pinned in THIRD_PARTY.md. */
import {getName,putName,nameBytes} from '@radiofoundry/codeplug/fields.js';
import {decodeArea,putArea,KV_ADDR,KV_SIZE} from '@radiofoundry/codeplug/kv.js';
import {CodeplugImage,TFTP_SIZE} from '@radiofoundry/codeplug/image.js';
import {classify} from '@radiofoundry/codeplug/detect.js';
import {decode,encode,empty,validate,numberAll} from '@radiofoundry/codeplug/model.js';
import {identityKey,MODE_LIMITS} from '@radiofoundry/codeplug/channelmodes.js';
import {importQdmr} from '@radiofoundry/codeplug/qdmr.js';
import {parse,stringify,Tag} from '@radiofoundry/codeplug/yaml.js';
import {zip} from '@radiofoundry/flasher/zip.js';
import {sha256} from '@radiofoundry/flasher/bytes.js';

const MAX_BYTES=32*1024*1024;
const TABLES=['channels','contacts','rxLists','zones','systems','dtmfContacts','aprs'];
const counts=m=>Object.fromEntries(TABLES.map(t=>[t,(m[t]||[]).length]));
const scalar=v=>v instanceof Tag?v.value:v;
const text=v=>String(scalar(v)??'');
const copy=v=>JSON.parse(JSON.stringify(v));
const problem=p=>({level:p.level,table:p.table,field:p.field,code:p.code});
function fail(message){throw Error(message);}
function readYaml(source){
  const doc=parse(source);
  if(!doc||typeof doc!=='object'||Array.isArray(doc))fail('La base YAML non è un codeplug.');
  if(!['channels','contacts','zones','radioFoundry'].some(k=>k in doc))fail('Il file YAML non contiene tabelle di codeplug.');
  checkDocument(doc);
  const model=empty(),result=importQdmr(model,source);
  const errors=validate(model).filter(p=>p.level==='error');
  if(errors.some(p=>p.code==='settings_area_full'))fail('Area impostazioni RadioFoundry piena (settings_area_full): le voci condividono 4 KiB; 256 è il massimo nominale, non lo spazio garantito.');
  if(errors.length)fail('Codeplug YAML non valido: '+errors.map(p=>p.table+'/'+p.field+': '+p.code).join('; '));
  return {doc,model,notes:result.notes};
}
function definitions(doc){
  const out=[];
  for(const key of ['radioIDs','contacts','groupLists','channels','zones','positioning']){
    const rows=doc[key]||[];if(!Array.isArray(rows))fail('Tabella YAML non valida: '+key);
    for(const row of rows){
      const value=key==='contacts'||key==='channels'||key==='radioIDs'||key==='positioning'?Object.values(row||{})[0]:row;
      if(!value||typeof value!=='object')fail('Record YAML non valido: '+key);
      out.push({key,value});
    }
  }
  const systems=doc.radioFoundry?.systems||[];
  if(!Array.isArray(systems))fail('Tabella sistemi YAML non valida.');
  systems.forEach(value=>out.push({key:'systems',value}));return out;
}
function systemIdentity(s){
  if(s.type===1&&s.fields?.capPlus)return 'CAPPLUS:'+JSON.stringify(s.entries.filter(e=>e.cls===0).map(e=>[e.chan,e.rxHz,e.cc??s.fields.colorCode]).sort((a,b)=>a[0]-b[0]));
  return identityKey(s);
}
function checkDocument(doc){
  const defs=definitions(doc),ids=new Map();
  const systems=doc.radioFoundry?.systems||[];
  if(systems.some(s=>!Array.isArray(s.entries??[])))fail('Tabella delle voci di sistema non valida.');
  if(systems.reduce((n,s)=>n+(s.entries||[]).length,0)>MODE_LIMITS.entries)fail('Il formato RadioFoundry ammette 256 voci di sistema complessive nel codeplug.');
  for(const {key,value} of defs){
    const id=text(value.id);if(!id)fail('Record senza ID nella tabella '+key);
    if(ids.has(id))fail('ID YAML duplicato: '+id);ids.set(id,key);
  }
  const ref=(value,kind,label)=>{
    if(value==null||value instanceof Tag||text(value)==='')return;
    if(ids.get(text(value))!==kind)fail('Riferimento YAML non risolto: '+label);
  };
  for(const {key,value:v} of defs){
    if(key==='channels'){
      for(const [field,kind] of [['contact','contacts'],['groupList','groupLists'],['radioId','radioIDs'],['aprs','positioning']])ref(v[field],kind,field);
      ref(v.radioFoundry?.system,'systems','system');ref(v.radioFoundry?.fallback,'channels','fallback');
    }
    if(key==='groupLists'){
      if(!Array.isArray(v.contacts||[])||(v.contacts||[]).length>32)fail('Lista RX oltre 32 membri o non valida.');
      for(const r of v.contacts||[])ref(r,'contacts','groupList.contacts');
    }
    if(key==='zones')for(const side of ['A','B']){
      if(!Array.isArray(v[side]||[])||(v[side]||[]).length>80)fail('Zona oltre 80 canali o non valida.');
      for(const r of v[side]||[])ref(r,'channels','zone.'+side);
    }
    if(key==='positioning')ref(v.revert,'channels','revert');
    if(key==='systems'){
      if(v.settings?.capPlus){
        const f=v.settings, rows=v.entries||[];
        if(v.type!=='T3'||typeof f.capPlus!=='boolean'||(f.capPlusTx!==undefined&&typeof f.capPlusTx!=='boolean')||f.dialGroups||rows.length>8||!rows.some(e=>e.control)||rows.some(e=>!Number.isInteger(e.chan)||e.chan<1||e.chan>8)||new Set(rows.map(e=>e.chan)).size!==rows.length||new Set(rows.map(e=>String(e.rxHz))).size!==rows.length)fail('Piano Capacity Plus sperimentale non valido.');
      }
      ref(v.fallback,'channels','system.fallback');
      if(v.type==='T3'&&(v.settings?.sites||[]).length>8)fail('Whitelist Tier III oltre otto siti. Controlli e LCN non sono limitati a quattro/otto dal formato.');
    }
  }
  ref(doc.settings?.defaultID,'radioIDs','settings.defaultID');
}
function inspect(base){
  if(base.format==='yaml')return readYaml(base.text);
  const image=CodeplugImage.from(base.bytes),found=classify(base.bytes);
  if(!['openfw','blank'].includes(found.layout))fail('La base BIN non è nel formato nativo RadioFoundry. Salvala dal Codeplug Editor.');
  const model=decode(image),errors=validate(model).filter(p=>p.level==='error');
  if(errors.length)fail('La base BIN contiene errori: '+errors.map(p=>p.table+'/'+p.field+': '+p.code).join('; '));
  const refs=[];
  for(const c of [...model.channels,...model.vfo.filter(Boolean)])refs.push(c.contact,c.rxList,c.aprs,c.system,c.fallback);
  for(const z of model.zones)refs.push(...z.channels);
  for(const l of model.rxLists)refs.push(...l.contacts);
  for(const system of model.systems)refs.push(system.fallback);
  if(refs.some(r=>typeof r==='number'))fail('La base BIN contiene riferimenti pendenti: correggili e salva nuovamente in RadioFoundry.');
  const canonical=encode(model).bytes;
  if(canonical.length!==image.bytes.length||canonical.some((v,i)=>v!==image.bytes[i]))fail('La base BIN richiede una normalizzazione: aprila e salvala in RadioFoundry prima della fusione.');
  return {model,notes:[]};
}
export function loadBase(filename,input){
  const bytes=new Uint8Array(input);
  if(!bytes.length||bytes.length>MAX_BYTES)fail('Codeplug base vuoto o oltre 32 MiB.');
  const format=/\.ya?ml$/i.test(filename)?'yaml':/\.bin$/i.test(filename)?'bin':null;
  if(!format)fail('Scegli una base .bin nativa RadioFoundry oppure .yaml/.yml.');
  if(format==='bin'&&bytes.length<TFTP_SIZE)fail('Base BIN troppo corta per il formato RadioFoundry.');
  const base={filename,format,...(format==='yaml'?{text:new TextDecoder('utf-8',{fatal:true}).decode(bytes)}:{bytes:bytes.slice()})};
  const loaded=inspect(base);return {...base,summary:counts(loaded.model),warnings:loaded.notes.map(n=>'Nota importatore base: '+n.code)};
}
function checkSystems(base,addition,options){
  if(!options||typeof options!=='object'||Array.isArray(options)||Object.keys(options).some(k=>k!=='allowSystemPartitions')
     ||options.allowSystemPartitions!==undefined&&typeof options.allowSystemPartitions!=='boolean')fail('Opzioni della fusione non valide.');
  const existing=new Set((base.systems||[]).map(systemIdentity).filter(Boolean)),added=new Map();
  for(const s of addition.systems||[]){
    const key=systemIdentity(s);
    if(key&&existing.has(key))fail('Sistema già presente nella base: '+s.name+'. Deseleziona la rete dalle aggiunte; il sistema esistente non viene sovrascritto.');
    if(key&&added.has(key)&&!(options.allowSystemPartitions&&s.type===1))fail('Sistema già presente nelle aggiunte: '+s.name+'. I profili equivalenti richiedono l’opzione esplicita di suddivisione.');
    if(key){const names=added.get(key)||[];names.push(s.name);added.set(key,names);}
  }
  return [...added].filter(([,names])=>names.length>1).map(([identity,profiles])=>({identity,profiles,selection:'manual'}));
}
function uniqueName(value,used,max=16){
  const size=s=>new TextEncoder().encode(s).length;
  const trim=(s,n)=>{let r=String(s);while(size(r)>n)r=Array.from(r).slice(0,-1).join('');return r;};
  let candidate=trim(value,max),n=2;
  while(used.has(candidate)){const suffix='~'+n++;candidate=trim(value,max-size(suffix))+suffix;}
  used.add(candidate);return candidate;
}
function renameModels(base,addition){
  const renamed=[];
  for(const table of TABLES){
    const used=new Set((base[table]||[]).map(r=>r.name));
    for(const row of addition[table]||[]){
      const original=row.name,next=uniqueName(original,used,table==='aprs'?8:16);
      if(next!==original){row.name=next;renamed.push({table,from:original,to:next});}
    }
  }
  return renamed;
}
function remapDocument(baseDoc,additionDoc){
  const incoming=copy(additionDoc),old=definitions(baseDoc),added=definitions(incoming);
  const used=new Set(),map=new Map();let number=1;
  function collect(value){if(value&&typeof value==='object'){if(value.id!=null)used.add(text(value.id));Object.values(value).forEach(collect);}}
  collect(baseDoc);
  for(const d of added){let id;do{id='dmra_add_'+number++;}while(used.has(id));used.add(id);map.set(text(d.value.id),id);}
  const arrays=new Set(['contacts','A','B']),singles=new Set(['id','contact','groupList','radioId','radioID','system','fallback','revert','aprs']);
  function walk(value,key=''){
    if(Array.isArray(value))return value.map(v=>v&&typeof v==='object'?walk(v):arrays.has(key)?map.get(text(v))??v:walk(v));
    if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,walk(v,k)]));
    return singles.has(key)?map.get(text(value))??value:value;
  }
  const next=walk(incoming),renamed=[];
  for(const key of ['radioIDs','contacts','groupLists','channels','zones','positioning','systems']){
    const usedNames=new Set(old.filter(d=>d.key===key).map(d=>text(d.value.name)));
    for(const d of definitions(next).filter(d=>d.key===key)){
      const original=text(d.value.name),name=uniqueName(original,usedNames,key==='positioning'?8:16);
      if(name!==original){d.value.name=name;renamed.push({table:key,from:original,to:name});}
    }
  }
  for(const key of ['radioIDs','contacts','groupLists','channels','zones','positioning'])if(next[key]?.length){baseDoc[key]??=[];baseDoc[key].push(...next[key]);}
  if(next.radioFoundry?.systems?.length){baseDoc.radioFoundry??={};baseDoc.radioFoundry.systems??=[];baseDoc.radioFoundry.systems.push(...next.radioFoundry.systems);}
  return {doc:baseDoc,renamed,remapped_ids:map.size};
}
function duplicateChannels(base,addition){
  const signature=c=>[c.mode,c.kind||0,c.rxHz,c.txHz,c.colorCode,c.timeslot,c.contact?.id??0].join(':');
  const have=new Set(base.channels.map(signature));return addition.channels.filter(c=>have.has(signature(c))).length;
}
function executableSystems(model){
  numberAll(model);
  if((model.systems||[]).some(s=>s.type===1&&s.number>8))fail('RadioFoundry esegue Tier III solo nei primi 8 slot sistema. Libera uno slot nella base.');
}
function checkAddition(doc){
  const positive=v=>{const n=typeof v==='number'?v:Number(String(v).replace(/\s*MHz$/i,''))*1e6;return Number.isInteger(n)&&n>0&&n%10===0;};
  for(const s of doc.radioFoundry?.systems||[])if(s.type==='T3'){
    if(!(s.entries||[]).some(e=>e.control===true))fail('Aggiunta Tier III senza canale di controllo.');
    for(const e of s.entries||[])if(typeof e.control!=='boolean'||!positive(e.rxHz)||!positive(e.txHz))fail('Ogni LCN aggiunto richiede ruolo, RX e TX positive sulla griglia di 10 Hz. Usa TX=RX se uplink non noto.');
  }
  for(const row of doc.channels||[]){const c=Object.values(row)[0];if(!positive(c.rxFrequency)||!positive(c.txFrequency))fail('Ogni canale aggiunto richiede RX e TX positive sulla griglia di 10 Hz.');}
  for(const row of doc.contacts||[])if(row.dmr?.type==='AllCall'&&Number(row.dmr.number)!==0xFFFFFF)fail('AllCall RadioFoundry richiede 16777215. Usa GroupCall per All Call locali, di zona o personalizzate.');
}
// Validate generated additions with the real storage-area budget even when no
// base is loaded. The 256 keyed entry slots are only a nominal upper bound.
export function verifyAddition(additionYaml){
  const incoming=readYaml(additionYaml);checkAddition(incoming.doc);executableSystems(incoming.model);
  if(incoming.notes.length)fail('Le aggiunte contengono elementi non importabili: '+incoming.notes.map(n=>n.code).join(', '));
  return {counts:counts(incoming.model),validation:validate(incoming.model).map(problem)};
}
export function merge(base,additionYaml,options={}){
  // Re-read for every preview/download; never mutate the loaded base or its bytes.
  const original=inspect(base),incoming=readYaml(additionYaml);
  checkAddition(incoming.doc);
  if(incoming.notes.length)fail('Le aggiunte contengono elementi non importabili: '+incoming.notes.map(n=>n.code).join(', '));
  const before=counts(original.model),added=counts(incoming.model);
  if([...original.model.systems,...incoming.model.systems].reduce((n,s)=>n+s.entries.length,0)>MODE_LIMITS.entries)fail('La fusione supera le 256 voci di sistema complessive del formato RadioFoundry.');
  const partitions=checkSystems(original.model,incoming.model,options);
  const audit={format:base.format,before,added,system_partitions:partitions,after:null,renamed:[],warnings:[...base.warnings],remapped_ids:0};
  if([...original.model.systems,...incoming.model.systems].some(s=>s.fields?.capPlus))audit.warnings.push('Contiene Capacity Plus nativo sperimentale: occorre firmware/editor compatibile con il flag capPlus (DM32-nxdn-p25). RadioFoundry standard e Capsule+ main verificati non lo implementano.');
  audit.runtime_tables=[...original.model.systems.map(s=>({s,source:'base'})),...incoming.model.systems.map(s=>({s,source:'addition'}))]
    .filter(({s})=>s.type===1&&!s.fields.capPlus).map(({s,source})=>{const channels=s.entries.filter(e=>e.cls===0);return {name:s.name,source,stored:channels.length,runtime_table_limit:8,loaded_lcns:channels.slice(0,8).map(e=>e.chan),stored_only_lcns:channels.slice(8).map(e=>e.chan),loaded_control_lcns:channels.slice(0,8).filter(e=>e.control).slice(0,4).map(e=>e.chan),stored_only_control_lcns:channels.filter(e=>e.control&&!channels.slice(0,8).filter(e=>e.control).slice(0,4).includes(e)).map(e=>e.chan)};});
  audit.runtime_table_complete=audit.runtime_tables.every(s=>!s.stored_only_lcns.length);
  for(const s of audit.runtime_tables)if(s.stored_only_lcns.length)audit.warnings.push(s.name+': '+s.stored+' LCN conservati nel formato editor; il firmware corrente carica le prime 8 mappature esplicite. LCN solo memorizzati oltre la tabella: '+s.stored_only_lcns.join(', ')+'. Servono piano, apprendimento o firmware esteso per seguirli.');
  audit.runtime_controls_complete=audit.runtime_tables.every(s=>!s.stored_only_control_lcns.length);
  audit.runtime_compatible=audit.runtime_table_complete&&audit.runtime_controls_complete;
  for(const s of audit.runtime_tables)if(s.stored_only_control_lcns.length)audit.warnings.push(s.name+': controlli salvati oltre la ricerca firmware (primi 4 nelle prime 8 mappature): '+s.stored_only_control_lcns.join(', ')+'.');
  if(partitions.length)audit.warnings.push('Profili con la stessa identità di rete aggiunti esplicitamente: passaggio manuale, nessun roaming automatico tra profili.');
  const duplicates=duplicateChannels(original.model,incoming.model);
  if(duplicates)audit.warnings.push(duplicates+' canali con parametri RX/TG già presenti: aggiunti separatamente, senza deduplicare reti diverse.');
  if(base.format==='yaml'){
    const combined=remapDocument(original.doc,incoming.doc);checkDocument(combined.doc);
    const output=stringify(combined.doc),checked=readYaml(output);
    executableSystems(checked.model);
    audit.after=counts(checked.model);audit.renamed=combined.renamed;audit.remapped_ids=combined.remapped_ids;
    audit.warnings.push(...checked.notes.map(n=>'Nota importatore YAML: '+n.code));
    return {format:'yaml',filename:'DMRAnalyzer_Codeplug_unito.yaml',text:output,audit};
  }
  const target=original.model;
  const preserved=Object.fromEntries([...TABLES,'general','vfo','iddb'].map(key=>[key,TABLES.includes(key)
    ?target[key].map(row=>({slot:row[key==='zones'?'slot':'number'],value:JSON.stringify(row)}))
    :JSON.stringify(target[key])]));
  audit.renamed=renameModels(target,incoming.model);
  for(const table of TABLES){
    for(const row of incoming.model[table]||[]){row.number=null;if(table==='zones')delete row.slot;}
    target[table].push(...incoming.model[table]);
  }
  // Existing general settings, VFO, modeSettings, ID database and image stay from
  // the base. Incoming globals never replace those of the user's radio.
  numberAll(target);
  executableSystems(target);
  const problems=validate(target);const errors=problems.filter(p=>p.level==='error');
  if(errors.length)fail('Fusione oltre i limiti o non valida: '+errors.map(p=>p.table+'/'+p.field+': '+p.code).join('; '));
  const image=encode(target),roundtrip=decode(image);
  audit.after=counts(roundtrip);
  for(const table of TABLES)if(audit.after[table]!==before[table]+added[table])fail('Rilettura BIN incompleta: '+table+'. Nessun file generato.');
  for(const key of [...TABLES,'general','vfo','iddb']){
    const changed=TABLES.includes(key)?preserved[key].some(old=>JSON.stringify(roundtrip[key].find(row=>row[key==='zones'?'slot':'number']===old.slot))!==old.value)
      :JSON.stringify(roundtrip[key])!==preserved[key];
    if(changed)fail('Rilettura BIN modifica dati preesistenti: '+key+'. Nessun file generato.');
  }
  audit.base_records_preserved=true;
  audit.validation=problems.map(problem);
  if(problems.some(p=>p.level==='warning'))audit.warnings.push('Il codeplug unito contiene avvisi di validazione: consulta validation nel rapporto di fusione.');
  return {format:'bin',filename:'DMRAnalyzer_Codeplug_unito.bin',bytes:image.bytes,audit};
}

// The editor recognises this manifest and validates the image SHA-256. It is
// an edited codeplug image, not a physical-radio backup or a firmware restore.
export async function bundle(result,extras={}){
  if(result.format!=='bin')fail('Il pacchetto nativo RadioFoundry richiede una base BIN. Per YAML estrai e apri il file YAML.');
  const manifest={format:'rfoundry-backup/1',created:new Date().toISOString(),radio:{board:null,name:'DMRAnalyzer codeplug'},firmware_now:{kind:'unknown'},codeplug_only:true,
    origin:'Merged supplied codeplug image, not a physical-radio backup',
    parts:[{file:result.filename,what:'spi-flash',addr:'0x00000000',size:result.bytes.length,sha256:await sha256(result.bytes),complete:false}],
    notes:['Open in the RadioFoundry Codeplug Editor. Do not use flasher Restore.']};
  const files={...extras,[result.filename]:result.bytes,'backup.json':JSON.stringify(manifest,null,2)};
  return zip(Object.entries(files).map(([name,value])=>({name,data:typeof value==='string'?new TextEncoder().encode(value):value})));
}

// Native keyed-settings bridge. Protocol adapters append free records without
// decoding/re-encoding unrelated channel modes or modifying the supplied base.
export function nativeSettings(input=null){
  const bytes=input===null?encode(empty()).bytes:new Uint8Array(input).slice();
  if(bytes.length<TFTP_SIZE||bytes.length>MAX_BYTES)fail('Base BIN nativa vuota, troppo corta o oltre 32 MiB.');
  if(!['openfw','blank'].includes(classify(bytes).layout))fail('Serve un BIN nativo RadioFoundry/M17Forge salvato dal Codeplug Editor.');
  const area=decodeArea(bytes);
  if(!['valid','empty'].includes(area.state))fail('Area impostazioni danneggiata o di versione successiva: nessuna modifica eseguita.');
  return {bytes,entries:area.entries.map(e=>({key:e.key,value:e.value.slice()})),state:area.state,
    used:area.entries.reduce((n,e)=>n+4+e.value.length,0),max:KV_SIZE-(area.state==='valid'?bytes[KV_ADDR+5]:16)};
}
export function appendSettings(input,additions){
  const base=nativeSettings(input),used=new Set(base.entries.map(e=>e.key)),entries=base.entries.slice();
  if(!Array.isArray(additions)||!additions.length)fail('Nessuna memoria selezionata.');
  for(const entry of additions){
    if(!Number.isInteger(entry.key)||entry.key<0||entry.key>65535||used.has(entry.key))fail('Chiave occupata o duplicata: nessun dato esistente viene sovrascritto.');
    const value=Uint8Array.from(entry.value);if(value.length>4096)fail('Record troppo grande.');
    used.add(entry.key);entries.push({key:entry.key,value});
  }
  const bytes=base.bytes.slice();
  if(!putArea(bytes,entries))fail('Area impostazioni piena: non è possibile aggiungere tutte le memorie.');
  const checked=nativeSettings(bytes);
  if(checked.entries.length!==entries.length||entries.some((e,i)=>e.key!==checked.entries[i].key||e.value.length!==checked.entries[i].value.length||e.value.some((b,j)=>b!==checked.entries[i].value[j])))fail('Rilettura delle impostazioni incompleta. Nessun file generato.');
  if(bytes.some((b,i)=>(i<KV_ADDR||i>=KV_ADDR+KV_SIZE)&&b!==base.bytes[i]))fail('Modifiche fuori dall’area impostazioni. Nessun file generato.');
  return {bytes,used:checked.used,max:checked.max,base_records_preserved:true};
}

// Native radio text uses Latin-1/font glyphs and three-byte BMP characters;
// two-byte UTF-8 would render accented names incorrectly on the radio.
export const nativeNameSize=value=>nameBytes(value);
export function nativeName(value){
  if(nameBytes(value)>12)fail('Nome memoria oltre 12 byte nel formato radio.');
  const bytes=new Uint8Array(12);putName(bytes,0,12,value);
  for(let i=0;i<bytes.length;i++)if(bytes[i]===255)bytes[i]=0;
  if(getName(bytes,0,12)!==value)fail('Il nome contiene caratteri non rappresentabili dal formato radio.');
  return bytes;
}
export const nativeReadName=bytes=>getName(bytes,0,bytes.length);
