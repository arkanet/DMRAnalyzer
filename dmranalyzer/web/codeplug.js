/* Independent RadioFoundry YAML adapter. Profiles stay vendor neutral. */
'use strict';
globalThis.DMRCodeplug=(()=>{
  const LIMITS={systems:8,controls:4,systemChannels:8,sites:8,contacts:1024,groupLists:76,groupMembers:32,channels:1024,zones:68,zoneChannels:80};
  const MODELS=['TINY','SMALL','LARGE','HUGE'];
  const hz=text=>{const n=Number(text)*1e6;return Number.isFinite(n)&&n>0?Math.round(n):null;};
  const freq=n=>(n/1e6).toFixed(5)+' MHz';
  const name=s=>{let v=String(s).replace(/[\r\n\t]/g,' ').trim();while(new TextEncoder().encode(v).length>16)v=Array.from(v).slice(0,-1).join('');return v;};
  const detectedName=p=>p.detected_name||p.name||(MODELS.includes(p.model)?p.model+' NET '+p.network_id:p.key.replace(':',' '));
  const networkName=(p,choice)=>name(choice.name?.trim()||detectedName(p));
  function identifierPlan(p,wanted,options){
    const observed=r=>r.sites.some(n=>n===null||wanted.has(n));
    const valid=r=>Number.isInteger(r.id)&&r.id>0&&r.id<=0xFFFFFF;
    const unique=rows=>[...new Map(rows.map(r=>[r.id,r])).values()].sort((a,b)=>a.id-b.id);
    const confirmed=r=>r.export_default!==false||options.weakIdentifiers===true;
    const tg=unique(p.talkgroups.filter(r=>observed(r)&&valid(r)&&confirmed(r)));
    const radios=options.privateContacts?unique(p.contacts.filter(r=>observed(r)&&valid(r)&&r.id<=0xFFFCDF&&confirmed(r))):[];
    return {tg,radios,mapping:[...tg.map(r=>({id:r.id,kind:'talkgroup',classification:r.classification||'talkgroup',contact_type:r.id===0xFFFFFF?'AllCall':'GroupCall',group_list_member:true})),
      ...radios.map(r=>({id:r.id,kind:'radio',contact_type:'PrivateCall',group_list_member:false}))],
      excluded:[...(p.unclassified_destinations||[]).filter(observed).map(r=>({id:r.id,reason:'tipo destinazione non determinato'})),
        ...[...p.talkgroups,...(options.privateContacts?p.contacts:[])].filter(r=>observed(r)&&!confirmed(r)).map(r=>({id:r.id,kind:r.kind,reason:'evidenza decoder non confermata',evidence_level:r.evidence_level})),
        ...p.contacts.filter(r=>observed(r)&&r.id>0xFFFCDF).map(r=>({id:r.id,reason:'indirizzo individuale riservato, non contatto utente'}))]};
  }
  function yaml(value,indent=0){
    const pad=' '.repeat(indent);
    const scalar=v=>v===null?'null':typeof v==='string'?JSON.stringify(v):String(v);
    if(Array.isArray(value))return value.length?value.map(v=>{
      if(v&&typeof v==='object')return pad+'- '+yaml(v,indent+2).slice(indent+2);
      return pad+'- '+scalar(v);
    }).join('\n'):pad+'[]';
    return Object.entries(value).map(([k,v])=>{
      if(Array.isArray(v)&&!v.length)return pad+k+': []';
      if(v&&typeof v==='object'&&!Object.keys(v).length)return pad+k+': {}';
      return pad+k+':'+(v&&typeof v==='object'?'\n'+yaml(v,indent+2):' '+scalar(v));
    }).join('\n');
  }
  // Stable keys refer to acquired rows, never to their editable LCN/RX values.
  function channelRows(p,manualRows=[]){
    const rows=[];
    for(const s of p.sites){
      rows.push({id:'master:'+s.site,site:s.site,control:true,channel:s.channel??null,rxHz:s.freq_hz??null,cc:s.cc??null,tag:s.tag,channel_status:s.channel_status});
      const seen=new Set();
      for(const t of p.traffic_channels||[]){
        if(t.site!==s.site)continue;
        const rx=hz(t.freq_mhz),key=t.channel+':'+rx;
        if(seen.has(key)||(t.channel===s.channel&&rx===s.freq_hz))continue;
        seen.add(key);
        rows.push({id:'traffic:'+s.site+':'+key,site:s.site,control:false,channel:t.channel??null,rxHz:rx,cc:t.cc??t.color_code??null,tag:t.tag,channel_status:t.channel_status,evidence:t.evidence});
      }
    }
    return rows.concat(manualRows.map(r=>({...r,control:false,cc:null,tag:'M',channel_status:'candidate'})));
  }
  function targetSupport(p){
    const protocol=p.protocol||(MODELS.includes(p.model)?'TIER_III':p.model)||'UNKNOWN';
    const family=protocol==='INVENTORY'?null:{CAPACITY_PLUS:'Capacity Plus',CONNECT_PLUS:'Connect Plus',TIER_II:'DMR Tier II'}[protocol]||{CAPACITY_PLUS:'Capacity Plus',CONNECT_PLUS:'Connect Plus',TIER_II:'DMR Tier II'}[p.model];
    const tier3=MODELS.includes(p.model)&&!family&&['TIER_III','CAPACITY_MAX'].includes(protocol);
    const supported=!!family||(tier3&&p.verified_topology===true);
    const mode=family?'conventional':'tier3';
    let reason='';
    if(protocol==='TIER_II')reason='Portante DMR convenzionale / Tier II candidata: export RX per frequenza e CC, senza inventare NET o collegamenti con altre portanti.';
    else if(family)reason=family+': export come canali DMR convenzionali RX, con zona e TG della rete. Nessun inseguimento trunking, registrazione o roaming '+family+'.';
    else if(protocol==='INVENTORY')reason='Inventario senza topologia Tier III verificata: esportazione RadioFoundry Tier III non disponibile. Il profilo JSON resta esportabile.';
    else if(!tier3)reason='Protocollo '+protocol+' non supportato dall’esportatore RadioFoundry Tier III. Il profilo JSON resta esportabile.';
    else if(!supported)reason='Identità o topologia Tier III non verificata: completa l’analisi dei messaggi prima dell’export RadioFoundry. Il profilo JSON resta esportabile.';
    return {protocol,tier3,supported,mode,reason,referenceLabel:family==='Capacity Plus'?'Portante ricevuta':family==='Connect Plus'?'Controllo Connect Plus':tier3?'Master / controllo':'Portante del sito'};
  }
  function selectionRows(p,choice,wanted,localErrors){
    const manualRows=choice.manualRows||[];
    if(!Array.isArray(manualRows)||manualRows.length>128){localErrors.push('Massimo 128 righe manuali per rete.');return {edits:new Map(),rows:[]};}
    const manualIds=new Set();
    const safeManual=manualRows.filter(r=>{
      const valid=r&&typeof r.id==='string'&&/^manual:[0-9]+$/.test(r.id)&&!manualIds.has(r.id)&&p.sites.some(s=>s.site===r.site)
        &&Object.keys(r).every(k=>['id','site','channel','rxHz'].includes(k));
      if(!valid)localErrors.push('Riga manuale duplicata, fuori sito o non valida.');else manualIds.add(r.id);return valid;
    });
    const acquiredRows=channelRows(p,safeManual),edits=new Map();
    for(const e of choice.channelEdits||[]){
      const original=acquiredRows.find(r=>r.id===e.id);
      if(!original||!wanted.has(original.site)||edits.has(e.id)||typeof e.enabled!=='boolean'){
        localErrors.push('Modifica di canale duplicata, sconosciuta o fuori dai siti selezionati.');continue;
      }
      if(Object.keys(e).some(k=>!['id','enabled','channel','rxHz','txHz','control','colorCode','slots'].includes(k)))localErrors.push('Campo di modifica canale non riconosciuto.');
      if('control' in e&&typeof e.control!=='boolean')localErrors.push('Ruolo LCN non valido: scegli controllo o traffico.');
      edits.set(e.id,e);
    }
    const resolvedRows=acquiredRows.filter(r=>wanted.has(r.site)).map(original=>{
      const edit=edits.get(original.id)||{};
      const rxHz='rxHz' in edit?edit.rxHz:original.rxHz;
      return {...original,...edit,txHz:'txHz' in edit?edit.txHz:rxHz,txSource:'txHz' in edit&&edit.txHz!==rxHz?'manual':'rx_placeholder',original,manual:('channel' in edit&&edit.channel!==original.channel)||('rxHz' in edit&&edit.rxHz!==original.rxHz)};
    });
    return {edits,rows:resolvedRows};
  }
  function conventional(doc,p,choice,options){
    const errors=[],warnings=[],omitted=[],corrections=[];
    const wanted=new Set(choice.sites||p.sites.filter(s=>s.received).map(s=>s.site));
    const sites=p.sites.filter(s=>wanted.has(s.site));
    if(!sites.length||sites.length!==wanted.size)errors.push('Selezione dei siti vuota o non valida.');
    const {edits,rows}=selectionRows(p,choice,wanted,errors);
    const validCC=cc=>Number.isInteger(cc)&&cc>=0&&cc<=15;
    const siteCC=new Map(),channelCC=new Map();
    if(choice.colorCode!==undefined&&!validCC(choice.colorCode))errors.push('Color Code generale non valido: usa un intero da 0 a 15.');
    for(const e of choice.siteColorCodes||[]){
      if(!wanted.has(e.site)||!validCC(e.colorCode)||siteCC.has(e.site)&&siteCC.get(e.site)!==e.colorCode)errors.push('Color Code master non valido, in conflitto o fuori selezione.');
      siteCC.set(e.site,e.colorCode);
    }
    for(const e of choice.channelColorCodes||[]){
      const key=e.site+':'+e.channel+':'+e.rxHz;
      if(!wanted.has(e.site)||!validCC(e.colorCode)||channelCC.has(key)&&channelCC.get(key)!==e.colorCode)errors.push('Color Code per LCN non valido, in conflitto o fuori selezione.');
      channelCC.set(key,e.colorCode);
    }
    const carriers=new Map();
    for(const row of rows){
      if(row.enabled===false){omitted.push({row_id:row.id,site:row.site,reason:'riga deselezionata'});continue;}
      const site=sites.find(s=>s.site===row.site),origin='Site '+row.site+' / '+row.id;
      const slots=row.slots??[1,2];
      if(!Array.isArray(slots)||!slots.length||slots.length>2||new Set(slots).size!==slots.length||slots.some(n=>n!==1&&n!==2)){errors.push('Slot non validi: '+origin);continue;}
      if(!Number.isInteger(row.rxHz)||row.rxHz<=0||row.rxHz%10!==0){errors.push('RX MHz mancante o fuori griglia 10 Hz: '+origin+'. Completa il campo o deseleziona la riga.');continue;}
      if(!Number.isInteger(row.txHz)||row.txHz<=0||row.txHz%10!==0){errors.push('TX MHz mancante o fuori griglia 10 Hz: '+origin);continue;}
      if((row.tag!=='R'||row.rxHz!==row.original.rxHz)&&!options.allowProvisional){errors.push('Frequenza prevista o manuale: '+origin+'. Abilita i dati provvisori per includerla.');continue;}
      const master=rows.find(r=>r.site===row.site&&r.control),key=row.site+':'+row.original.channel+':'+row.original.rxHz;
      let resolved={cc:site.cc,source:'received_master'};
      if(validCC(choice.colorCode))resolved={cc:choice.colorCode,source:'manual_network'};
      if(siteCC.has(row.site))resolved={cc:siteCC.get(row.site),source:'manual_master'};
      if(master&&Object.hasOwn(edits.get(master.id)||{},'colorCode'))resolved={cc:master.colorCode,source:'manual_master'};
      if(!row.control&&validCC(row.original.cc))resolved={cc:row.original.cc,source:'received_channel'};
      if(channelCC.has(key))resolved={cc:channelCC.get(key),source:'manual_lcn'};
      if(Object.hasOwn(edits.get(row.id)||{},'colorCode'))resolved={cc:row.colorCode,source:row.control?'manual_master':'manual_lcn'};
      if(!validCC(resolved.cc)){errors.push('Color Code mancante o non valido: '+origin+'. Usa 0–15.');continue;}
      const carrierKey=row.site+':'+row.rxHz+':'+row.txHz+':'+resolved.cc;
      if(!carriers.has(carrierKey))carriers.set(carrierKey,{site:row.site,rxHz:row.rxHz,txHz:row.txHz,tx_source:row.txSource,cc:resolved.cc,slots:new Set(),origins:[],color_code_sources:[]});
      const carrier=carriers.get(carrierKey);slots.forEach(n=>carrier.slots.add(n));carrier.origins.push(row.id);carrier.color_code_sources.push({row_id:row.id,...resolved});
      if(row.manual||row.txSource==='manual'||Object.hasOwn(edits.get(row.id)||{},'colorCode')||Object.hasOwn(edits.get(row.id)||{},'slots'))corrections.push({row_id:row.id,original:row.original,selected:{channel:row.channel,rxHz:row.rxHz,txHz:row.txHz,tx_source:row.txSource,colorCode:resolved.cc,slots},source:'manual'});
    }
    if(!carriers.size)errors.push('Nessuna portante RX completa e selezionata.');
    // Encode the whole network key in IDs: file-local Capacity Plus groups and
    // reused numbers in other networks must never share contacts/lists/zones.
    const ns='conv_'+Array.from(p.key,c=>c.codePointAt(0).toString(16)).join('_');
    const label=p.network_id==null?'-'+p.key.split(':').at(-1).replace(/^FILE-/,'').slice(0,6):'N'+p.network_id;
    const prefix=p.protocol==='TIER_II'?'T2C'+(p.sites[0]?.cc??'X'):(p.protocol==='CONNECT_PLUS'||p.model==='CONNECT_PLUS'?'CN':'CP')+label;
    const identifiers=identifierPlan(p,wanted,options),{tg,radios}=identifiers;
    const refs=[];
    for(const r of [...tg,...radios]){
      const group=tg.includes(r),id=ns+(group?'_g':'_r')+r.id;
      doc.contacts.push({dmr:{id,name:name(prefix+(group?' G':' R')+r.id+(r.label?' '+r.label:'')),type:group?(r.id===0xFFFFFF?'AllCall':'GroupCall'):'PrivateCall',number:r.id,ring:false}});
      if(group)refs.push(id);
    }
    const groups=[];
    if(refs.length>1){
      for(let i=0;i<refs.length;i+=LIMITS.groupMembers){
        const members=refs.slice(i,i+LIMITS.groupMembers),id=ns+'_grp'+groups.length;
        doc.groupLists.push({id,name:name(prefix+' TG '+(groups.length+1)),contacts:members});groups.push({groupList:id,contact:members[0]});
      }
    }else groups.push(refs.length?{contact:refs[0]}:{});
    if(refs.length>LIMITS.groupMembers)warnings.push('Più di 32 TG: liste RX suddivise e canali replicati per lista, senza perdere TG.');
    if(!refs.length)warnings.push('Nessun TG rilevato nei siti selezionati: canali senza contatto/lista RX. Completa i TG in RadioFoundry o usa il monitor digitale della radio.');
    const channels=[];
    for(const carrier of carriers.values())for(const slot of [...carrier.slots].sort())for(const [g,group] of groups.entries()){
      const id=ns+'_ch'+channels.length;
      doc.channels.push({dmr:{id,name:name(prefix+' '+(channels.length+1)+'T'+slot+' S'+carrier.site+(groups.length>1?'G'+(g+1):'')),rxFrequency:freq(carrier.rxHz),txFrequency:freq(carrier.txHz),rxOnly:true,power:'Min',timeSlot:'TS'+slot,colorCode:carrier.cc,...group,radioFoundry:{acceptInvalidCrc:false}}});
      channels.push({id,site:carrier.site,rxHz:carrier.rxHz,cc:carrier.cc,slot,...group,origins:carrier.origins});
    }
    for(let i=0;i<channels.length;i+=LIMITS.zoneChannels)doc.zones.push({id:ns+'_zone'+i,name:name(Array.from(networkName(p,choice)).slice(0,12).join('')+' '+(i/LIMITS.zoneChannels+1)),A:channels.slice(i,i+LIMITS.zoneChannels).map(c=>c.id),B:[]});
    warnings.push('Export DMR convenzionale RX: nessun inseguimento trunking, registrazione o roaming '+(p.protocol||p.model)+'. Ogni slot selezionato genera un canale; TX=RX è un segnaposto con RX-only.');
    return {network:p.key,interpolation:choice.interpolation||null,name:networkName(p,choice),detected_name:detectedName(p),identifiers,mode:'conventional',sites:[...wanted],carriers:[...carriers.values()].map(c=>({...c,slots:[...c.slots].sort()})),channels,corrections,omitted,talkgroups:tg.length,zones:Math.ceil(channels.length/LIMITS.zoneChannels),contacts:tg.length+radios.length,group_lists:refs.length>1?groups.length:0,errors,warnings};
  }
  function assemble(profile,selections,options={}){
    const errors=[],warnings=[],audit=[],unsupported=[];
    const doc={version:'0.15.1',settings:{},radioIDs:[],contacts:[],groupLists:[],channels:[],zones:[],radioFoundry:{systems:[]}};
    const selected=new Set();
    if(!Array.isArray(selections)||!selections.length)errors.push('Seleziona almeno una rete.');
    for(const choice of selections){
      const p=profile.networks.find(p=>p.key===choice.key);
      if(!p||selected.has(choice.key)){errors.push('Rete assente o duplicata: '+choice.key);continue;}
      selected.add(p.key);
      if(choice.name!==undefined&&typeof choice.name!=='string'){errors.push(p.key+': nome rete non valido.');continue;}
      const localErrors=[],localWarnings=[],omitted=[];
      const support=targetSupport(p);
      if(!support.supported){
        errors.push(p.key+': '+support.reason);unsupported.push({network:p.key,protocol:support.protocol,reason:support.reason});
        audit.push({network:p.key,protocol:support.protocol,exportable:false,reason:support.reason,selection:choice});continue;
      }
      if(support.mode==='conventional'){
        const result=conventional(doc,p,choice,options);audit.push(result);
        errors.push(...result.errors.map(e=>p.key+': '+e));warnings.push(...result.warnings.map(w=>p.key+': '+w));continue;
      }
      if(!Number.isInteger(p.network_id)||p.network_id<0||p.network_id>[511,127,15,3][MODELS.indexOf(p.model)])localErrors.push('Network ID fuori dal range del modello.');
      const wanted=new Set(choice.sites||p.sites.filter(s=>s.received).map(s=>s.site));
      const sites=p.sites.filter(s=>wanted.has(s.site));
      if(!sites.length||sites.length!==wanted.size)localErrors.push('Selezione dei siti vuota o non valida.');
      if(sites.length>LIMITS.sites)localErrors.push('La whitelist RadioFoundry ammette al massimo 8 siti.');
      const {edits,rows:resolvedRows}=selectionRows(p,choice,wanted,localErrors);
      const manualPar=choice.par!==undefined&&choice.par!==null&&choice.par!=='auto';
      if(manualPar&&(!Number.isInteger(choice.par)||choice.par<0||choice.par>3))localErrors.push('PAR non valido: usa 00, 01, 10 o 11.');
      if(manualPar)localWarnings.push('PAR '+Number(choice.par).toString(2).padStart(2,'0')+' impostato manualmente: i valori acquisiti restano nelle evidenze; la rete via radio non viene modificata.');
      let allowed=new Set(['a','b']);
      for(const s of sites){
        const pars=manualPar?[{par:choice.par}]:(s.access||[]);
        let siteAllowed=new Set(['a','b']);
        pars.forEach(a=>{siteAllowed=new Set([...siteAllowed].filter(c=>a.par&(c==='a'?1:2)));});
        if(pars.length)allowed=new Set([...allowed].filter(c=>siteAllowed.has(c)));
      }
      const category=choice.category&&choice.category!=='auto'?choice.category:([...allowed][0]||'a');
      if(!allowed.has(category))localErrors.push('Categoria A/B incompatibile con i PAR dei siti selezionati.');
      if(!manualPar&&!sites.some(s=>(s.access||[]).length))localWarnings.push('PAR assente: categoria '+category.toUpperCase()+' scelta per il profilo RX, da verificare.');
      const overrides=choice.colorCode;
      const validCC=cc=>Number.isInteger(cc)&&cc>=0&&cc<=15;
      const siteCC=new Map(),channelCC=new Map();
      if(overrides!==undefined&&!validCC(overrides))localErrors.push('Color Code generale non valido: usa un intero da 0 a 15.');
      for(const row of choice.siteColorCodes||[]){
        if(!wanted.has(row.site)||!validCC(row.colorCode)){localErrors.push('Color Code master non valido o sito fuori selezione.');continue;}
        if(siteCC.has(row.site)&&siteCC.get(row.site)!==row.colorCode)localErrors.push('Color Code master in conflitto per Site '+row.site);
        siteCC.set(row.site,row.colorCode);
      }
      for(const row of choice.channelColorCodes||[]){
        if(!wanted.has(row.site)||!Number.isInteger(row.channel)||row.channel<1||row.channel>4094||!validCC(row.colorCode)
            ||(row.rxHz!==null&&(!Number.isInteger(row.rxHz)||row.rxHz<=0))){localErrors.push('Color Code per LCN non valido o sito fuori selezione.');continue;}
        const key=row.site+':'+row.channel+':'+row.rxHz;
        if(channelCC.has(key)&&channelCC.get(key)!==row.colorCode)localErrors.push('Color Code in conflitto per LCN '+row.channel+' del Site '+row.site);
        channelCC.set(key,row.colorCode);
      }
      function ccOf(s,channel,rx,observed){
        const key=s.site+':'+channel+':'+rx;
        if(channelCC.has(key))return {cc:channelCC.get(key),source:'manual_lcn'};
        if(validCC(observed))return {cc:observed,source:'received_channel'};
        if(siteCC.has(s.site))return {cc:siteCC.get(s.site),source:'manual_master'};
        if(validCC(overrides))return {cc:overrides,source:'manual_network'};
        return {cc:s.cc,source:'received_master'};
      }
      const table=new Map();
      function add(channel,rx,tx,resolved,control,origin,txSource){
        const {cc,source}=resolved;
        if(!Number.isInteger(channel)||channel<1||channel>4094||!Number.isInteger(rx)||rx<=0){localErrors.push('LCN o frequenza non determinati: '+origin);return;}
        if(rx%10!==0){localErrors.push('Frequenza fuori dalla griglia RadioFoundry di 10 Hz: '+origin);return;}
        if(!Number.isInteger(tx)||tx<=0||tx%10!==0){localErrors.push('TX MHz mancante o fuori griglia 10 Hz: '+origin);return;}
        if(!Number.isInteger(cc)||cc<0||cc>15){localErrors.push('Color Code non determinato: '+origin+'. Imposta un CC esplicito.');return;}
        const old=table.get(channel);
        if(old&&(old.rx!==rx||old.tx!==tx||old.cc!==cc)){localErrors.push('LCN '+channel+' riutilizzato con frequenza/CC diversi: seleziona un sottoinsieme coerente di siti.');return;}
        if(old&&old.control!==control){localErrors.push('Ruolo controllo/traffico in conflitto per LCN '+channel+'. Uniforma le righe dello stesso LCN.');return;}
        table.set(channel,{channel,rx,tx,tx_source:txSource,cc,control,origins:[...(old?.origins||[]),origin],color_code_sources:[...(old?.color_code_sources||[]),{origin,source,cc}]});
      }
      const corrections=[];
      for(const row of resolvedRows){
        const s=sites.find(s=>s.site===row.site),origin=(row.control?'controllo':'traffico')+' Site '+row.site;
        if(row.enabled===false){omitted.push({site:row.site,lcn:row.channel,row_id:row.id,reason:'riga deselezionata'});continue;}
        const provisional=row.manual||row.tag!=='R'||row.channel_status==='candidate';
        if(provisional&&!options.allowProvisional){
          if(row.original.control||row.enabled===true)localErrors.push('Site '+s.site+': frequenza o LCN candidato/manuale. Verifica e abilita i dati provvisori per includerlo.');
          else omitted.push({site:row.site,lcn:row.channel,reason:'frequenza prevista/non correlata'});
          continue;
        }
        if(provisional)localWarnings.push(origin+': mappa provvisoria/manuale accettata esplicitamente.');
        if(row.control&&!(Number(s.aloha_fids?.['0'])>=3)&&!(Number(s.slc_crc_valid)>=3))localWarnings.push('Site '+s.site+': ALOHA FID0 non confermato; RadioFoundry potrebbe non riconoscere il controllo vendor.');
        let resolved=ccOf(s,row.original.channel,row.original.rxHz,row.original.control?undefined:row.original.cc);
        if(Object.hasOwn(edits.get(row.id)||{},'colorCode'))resolved={cc:row.colorCode,source:row.control?'manual_master':'manual_lcn'};
        else if(!row.original.control){
          // A payload without its own CC inherits its site's edited master.
          const master=resolvedRows.find(r=>r.original.control&&r.site===row.site);
          if(!validCC(row.original.cc)&&!channelCC.has(s.site+':'+row.original.channel+':'+row.original.rxHz)&&master&&Object.hasOwn(edits.get(master.id)||{},'colorCode'))resolved={cc:master.colorCode,source:'manual_master'};
        }
        if(row.manual||row.control!==row.original.control||row.txSource==='manual'||Object.hasOwn(edits.get(row.id)||{},'colorCode'))corrections.push({row_id:row.id,site:row.site,original:row.original,selected:{channel:row.channel,rxHz:row.rxHz,txHz:row.txHz,tx_source:row.txSource,control:row.control,colorCode:resolved.cc},source:'manual'});
        // Missing traffic used to be silently omitted. Explicitly selected rows
        // must instead be completed before a target YAML is produced.
        if(!row.rxHz&&!row.control&&!edits.has(row.id)){omitted.push({site:row.site,lcn:row.channel,reason:'frequenza non determinata'});continue;}
        add(row.channel,row.rxHz,row.txHz,resolved,row.control,origin,row.txSource);
      }
      const entries=[...table.values()].sort((a,b)=>Number(b.control)-Number(a.control)||a.channel-b.channel);
      if(!entries.some(e=>e.control))localErrors.push('Nessun controllo valido.');
      if(entries.filter(e=>e.control).length>LIMITS.controls)localErrors.push('Massimo 4 controlli per sistema RadioFoundry. Seleziona meno siti.');
      if(entries.length>LIMITS.systemChannels)localErrors.push('Massimo 8 canali di sistema RadioFoundry. Nessun canale verrà troncato automaticamente.');
      if(omitted.length)localWarnings.push(omitted.length+' annunci di traffico esclusi: le chiamate su canali non mappati potrebbero non essere seguite.');
      const prefix=p.model[0]+p.network_id,systemId='sys_'+p.model+'_'+p.network_id;
      const controls=entries.filter(e=>e.control),base=controls[0];
      const identifiers=identifierPlan(p,wanted,options),{tg,radios}=identifiers;
      const references=[];
      for(const r of [...tg,...radios]){
        const group=tg.includes(r),id=systemId+(group?'_g':'_r')+r.id;
        // RadioFoundry maps AllCall contacts to 0xFFFFFF. Local, zone and custom
        // All Calls stay GroupCall so their actual numeric destination survives.
        doc.contacts.push({dmr:{id,name:name(prefix+(group?' G':' R')+r.id+(r.label?' '+r.label:'')),type:group?(r.id===0xFFFFFF?'AllCall':'GroupCall'):'PrivateCall',number:r.id,ring:false}});
        if(group)references.push(id);
      }
      if(!references.length&&options.monitor===false)localErrors.push('Nessun TG disponibile: abilita il monitor di tutti i TG o completa il censimento.');
      const channelRefs=[];
      function channel(suffix,groupList,contact){
        if(!base)return;
        const id=systemId+'_ch'+channelRefs.length;
        doc.channels.push({dmr:{id,name:name(prefix+' '+suffix),rxFrequency:freq(base.rx),txFrequency:freq(base.tx),rxOnly:true,power:'Min',timeSlot:'TS1',colorCode:base.cc,
          ...(groupList?{groupList}:{}),...(contact?{contact}:{}),radioFoundry:{mode:'T3',system:systemId,transmit:false,acceptInvalidCrc:false}}});
        channelRefs.push(id);
      }
      if(options.monitor!==false||!references.length)channel('ALL');
      for(let i=0;i<references.length;i+=LIMITS.groupMembers){
        const members=references.slice(i,i+LIMITS.groupMembers),id=systemId+'_grp'+(i/LIMITS.groupMembers+1);
        doc.groupLists.push({id,name:name(prefix+' TG '+(i/LIMITS.groupMembers+1)),contacts:members});
        channel('TG '+(i/LIMITS.groupMembers+1),id,members[0]);
      }
      // A channel's talkgroup list is network-scoped. No private radio is added
      // to a group list and no observed radio ID becomes this radio's own ID.
      for(let i=0;i<channelRefs.length;i+=LIMITS.zoneChannels)doc.zones.push({id:systemId+'_zone'+i,name:i===0?networkName(p,choice):name(Array.from(networkName(p,choice)).slice(0,12).join('')+' '+(i/LIMITS.zoneChannels+1)),A:channelRefs.slice(i,i+LIMITS.zoneChannels),B:[]});
      doc.radioFoundry.systems.push({id:systemId,type:'T3',name:networkName(p,choice),transmit:false,ownId:0,authenticates:false,sharing:'off',settings:{
        model:MODELS.indexOf(p.model),net:p.network_id,category,colorCode:base?.cc??1,allCalls:tg.some(r=>r.id===0xFFFFFF),followAll:options.monitor!==false,privateCalls:false,
        registerTalkgroups:false,learnSystem:false,acceptAls:false,acceptKill:false,acceptStun:false,noRoaming:false,ipGateway:false,planBaseHz:0,planSplitHz:0,sites:sites.map(s=>s.site)},
        entries:entries.map(e=>({control:e.control,chan:e.channel,rxHz:freq(e.rx),txHz:freq(e.tx),cc:e.cc}))});
      localWarnings.push('Solo ascolto: registrazione/TX e RoIP disabilitati. TX sempre valorizzata; TX=RX è un segnaposto, non un uplink rilevato. K/PSN non ricavati dai log.');
      audit.push({network:p.key,interpolation:choice.interpolation||null,name:networkName(p,choice),detected_name:detectedName(p),identifiers,mode:'tier3',sites:sites.map(s=>s.site),category,par:{source:manualPar?'manual':'observed',override:manualPar?choice.par:null,observations:sites.map(s=>({site:s.site,access:s.access||[]}))},corrections,entries,omitted,contacts:tg.length+radios.length,group_lists:Math.ceil(references.length/32),errors:localErrors,warnings:localWarnings});
      errors.push(...localErrors.map(s=>p.key+': '+s));warnings.push(...localWarnings.map(s=>p.key+': '+s));
    }
    if(doc.radioFoundry.systems.length>LIMITS.systems)errors.push('RadioFoundry esegue al massimo 8 sistemi Tier III.');
    for(const [key,limit,label] of [['contacts',LIMITS.contacts,'contatti'],['groupLists',LIMITS.groupLists,'liste TG'],['channels',LIMITS.channels,'canali'],['zones',LIMITS.zones,'zone']])if(doc[key].length>limit)errors.push('Limite RadioFoundry '+label+': '+doc[key].length+' > '+limit+'. Nessun troncamento automatico.');
    return {ready:!errors.length,errors,warnings,audit,unsupported,document:errors.length?null:doc,yaml:errors.length?null:'# DMRAnalyzer · RadioFoundry · SOLO ASCOLTO\n'+yaml(doc)+'\n'};
  }
  function instructions(result){
    if(!result.ready)throw Error('Completa e verifica la selezione prima di generare le istruzioni.');
    const md=s=>String(s??'').replace(/[\r\n]/g,' ').replace(/\|/g,'\\|');
    const lines=['# Aggiunta manuale in RadioFoundry','','Salva una copia del codeplug aperto. Aggiungi le voci seguenti senza sostituire le tabelle esistenti. Le nuove reti e i nuovi canali sono in sola ricezione. TX=RX è un segnaposto quando l’uplink non è noto.',''];
    for(const a of result.audit){
      lines.push('## '+md(a.name),'','Identità acquisita: '+md(a.network)+'. Nome rilevato: '+md(a.detected_name)+'.','');
      if(a.mode==='tier3'){
        lines.push('Crea un sistema **Tier III**, categoria **'+a.category.toUpperCase()+'**, siti **'+a.sites.join(', ')+'**. Disattiva trasmissione, autenticazione e registrazione TG. Conserva l’ID proprio della radio già presente nella base.','',
          'Controllo = casella spuntata; traffico = casella vuota. Massimo 4 controlli, 8 LCN e 8 siti. Usa i numeri LCN qui riportati senza raddoppiarli per gli slot.','',
          '| LCN | Controllo | RX MHz | TX MHz | CC | Origine TX |','| --- | --- | --- | --- | --- | --- |');
        a.entries.forEach(e=>lines.push('| '+[e.channel,e.control?'Sì':'No',(e.rx/1e6).toFixed(5),(e.tx/1e6).toFixed(5),e.cc,e.tx_source==='manual'?'Manuale':'Segnaposto RX'].join(' | ')+' |'));
      }else{
        lines.push('Crea canali **DMR convenzionali RX-only**, senza sistema Tier III. Nessun inseguimento trunking per questa famiglia.','',
          '| Sito | RX MHz | TX MHz | CC | Slot |','| --- | --- | --- | --- | --- |');
        a.carriers.forEach(c=>lines.push('| '+[c.site,(c.rxHz/1e6).toFixed(5),(c.txHz/1e6).toFixed(5),c.cc,c.slots.join(', ')].join(' | ')+' |'));
      }
      lines.push('','| ID | Tipo contatto RadioFoundry | TGL |','| --- | --- | --- |');
      a.identifiers.mapping.forEach(r=>lines.push('| '+r.id+' | '+r.contact_type+' | '+(r.group_list_member?'Sì':'No')+' |'));
      if(a.identifiers.excluded.length)lines.push('','Esclusi: '+a.identifiers.excluded.map(r=>r.id+' ('+r.reason+')').join('; ')+'.');
      if(a.omitted.length)lines.push('','Righe LCN omesse: '+a.omitted.length+'. Consulta Verifica.json per i motivi.');
      lines.push('');
    }
    const d=result.document,contacts=new Map(d.contacts.map(c=>[c.dmr.id,c.dmr]));
    lines.push('## Liste TG da creare','','Le liste contengono solo contatti di gruppo, massimo 32 per lista. AllCall è usato esclusivamente per 16777215; le chiamate generali locali/personalizzate restano GroupCall con il proprio numero.','');
    d.groupLists.forEach(g=>lines.push('- **'+md(g.name)+'**: '+g.contacts.map(id=>contacts.get(id).number).join(', ')+'.'));
    lines.push('','## Canali e zone','','Aggiungi i canali indicati dal YAML selezionato, associandoli al proprio sistema, contatto e lista TG; RX e TX devono essere entrambe compilate. Il monitor “tutti i TG” è un’opzione del sistema e prevale sul filtro delle singole liste.','');
    const channelNames=new Map(d.channels.map(c=>{const v=c.dmr;return [v.id,v.name];}));
    d.zones.forEach(z=>lines.push('- **'+md(z.name)+'**: '+z.A.map(id=>md(channelNames.get(id))).join(', ')+'.'));
    return lines.join('\n')+'\n';
  }
  return {assemble,yaml,LIMITS,channelRows,targetSupport,detectedName,instructions};
})();
