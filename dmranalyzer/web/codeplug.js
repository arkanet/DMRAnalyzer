/* Independent RadioFoundry YAML adapter. Profiles stay vendor neutral. */
'use strict';
globalThis.DMRCodeplug=(()=>{
  const LIMITS={systems:8,runtimeControls:4,runtimeTableChannels:8,storedSystemEntries:256,sites:8,contacts:1024,groupLists:76,groupMembers:32,channels:1024,zones:68,zoneChannels:80};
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
      const seen=new Map();
      for(const t of p.traffic_channels||[]){
        if(t.site!==s.site)continue;
        const rx=hz(t.freq_mhz),key=t.channel+':'+rx;
        let row=seen.get(key)||rows.find(r=>r.site===s.site&&r.channel===t.channel&&r.rxHz===rx);
        if(!row){
          row={id:'traffic:'+s.site+':'+key,site:s.site,control:false,channel:t.channel??null,rxHz:rx,cc:t.cc??t.color_code??null,tag:t.tag,channel_status:t.channel_status,evidence:t.evidence};
          rows.push(row);
        }
        seen.set(key,row);
        if(Number.isInteger(t.lsn)){
          row.native_channels??=[];
          if(!row.native_channels.some(n=>n.lsn===t.lsn&&n.role===t.role))row.native_channels.push({lsn:t.lsn,timeslot:t.timeslot??null,carrier_lcn:t.channel,role:t.role??null,tag:t.tag,evidence:t.evidence});
        }
      }
    }
    return rows.concat(manualRows.map(r=>({...r,control:false,cc:null,tag:'M',channel_status:'candidate'})));
  }
  function targetSupport(p,choice={}){
    const protocol=p.protocol||(MODELS.includes(p.model)?'TIER_III':p.model)||'UNKNOWN';
    const family=protocol==='INVENTORY'?null:{CAPACITY_PLUS:'Capacity Plus',CONNECT_PLUS:'Connect Plus',TIER_II:'DMR Tier II'}[protocol]||{CAPACITY_PLUS:'Capacity Plus',CONNECT_PLUS:'Connect Plus',TIER_II:'DMR Tier II'}[p.model];
    const tier3=MODELS.includes(p.model)&&!family&&['TIER_III','CAPACITY_MAX'].includes(protocol);
    const supported=!!family||(tier3&&p.verified_topology===true);
    const nativeCap=protocol==='CAPACITY_PLUS'&&choice.motorolaMode==='experimental';
    const mode=nativeCap?'capacity_plus':family?'conventional':'tier3';
    let reason='';
    if(protocol==='TIER_II')reason='Portante DMR convenzionale / Tier II candidata: export RX per frequenza e CC, senza inventare NET o collegamenti con altre portanti.';
    else if(nativeCap)reason='Capacity Plus nativo sperimentale · formato DM32-nxdn-p25: un solo sito, LCN 1–8 e CC per ripetitore. Rest channel dinamico; solo ascolto. Richiede firmware/editor compatibili: non è il target RadioFoundry standard o Capsule+ main.';
    else if(family)reason=family+': export come canali DMR convenzionali RX, con zona e TG della rete. Nessun inseguimento trunking, registrazione o roaming '+family+'.';
    else if(protocol==='TETRA')reason='TETRA: esportazione del profilo JSON disponibile; il target RadioFoundry DMR non supporta sistemi TETRA.';
    else if(protocol==='INVENTORY')reason='Inventario senza topologia Tier III verificata: esportazione RadioFoundry Tier III non disponibile. Il profilo JSON resta esportabile.';
    else if(!tier3)reason='Protocollo '+protocol+' non supportato dall’esportatore RadioFoundry Tier III. Il profilo JSON resta esportabile.';
    else if(!supported)reason='Identità o topologia Tier III non verificata: completa l’analisi dei messaggi prima dell’export RadioFoundry. Il profilo JSON resta esportabile.';
    return {protocol,tier3,supported,mode,trunk:tier3||['CAPACITY_PLUS','CONNECT_PLUS'].includes(protocol)||['CAPACITY_PLUS','CONNECT_PLUS'].includes(p.model),nativeTrunk:(tier3&&supported)||nativeCap,numbering:tier3?'LPCN':'LCN',nativeNumbering:['Capacity Plus','Connect Plus'].includes(family)?'LSN':null,reason,referenceLabel:family==='Capacity Plus'?'Portante ricevuta':family==='Connect Plus'?'Controllo Connect Plus':tier3?'Master / controllo':'Portante del sito'};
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
  const PLAN_STEPS=[5000,6250,10000,12500,15000,20000,25000,30000];
  const partitionName=(value,index)=>{const suffix=' P'+index;let head=name(value);while(new TextEncoder().encode(head+suffix).length>16)head=Array.from(head).slice(0,-1).join('');return head+suffix;};
  function tier3Layout(p,choice,entries,sites,options){
    const strategy=choice.systemStrategy??'full',policy=choice.sitePolicy??'selected';
    const errors=[],warnings=[],siteIds=sites.map(s=>s.site);
    if(!['explicit','auto','plan','split','full'].includes(strategy))errors.push('Strategia di sistema non valida.');
    if(!['selected','any'].includes(policy))errors.push('Politica siti non valida.');
    const fitsTable=part=>part.entries.length<=LIMITS.runtimeTableChannels&&part.entries.some(e=>e.control)&&(policy==='any'||part.sites.length<=LIMITS.sites);
    const fits=part=>fitsTable(part)&&part.entries.filter(e=>e.control).length<=LIMITS.runtimeControls;
    const original={entries,sites:siteIds,covered:[],fixedPlan:null};
    if(policy==='any')warnings.push('Whitelist aperta: il sistema può usare qualsiasi sito della stessa MODEL/NET e categoria, non soltanto quelli selezionati.');
    let planned=null,reason='';
    if(strategy!=='split'){
      const source=choice.interpolation||p.frequency_plan;
      if(!options.allowProvisional)reason='Il piano richiede l’accettazione esplicita dei dati provvisori.';
      else if(!source||!Number.isInteger(source.first_lcn)||source.first_lcn<1||source.first_lcn>4094
        ||!Number.isInteger(source.base_hz)||source.base_hz<=0||!PLAN_STEPS.includes(source.step_hz))reason='Nessun piano RX valido acquisito o confermato manualmente.';
      else {
        const controls=entries.filter(e=>e.control),base=controls[0];
        if(base){
          const first=Math.min(...entries.map(e=>e.channel));
          const rxBase=source.base_hz+(first-source.first_lcn)*source.step_hz;
          const delta=base.rx-base.tx,txBase=rxBase-delta;
          if(!Number.isInteger(txBase)||txBase<=0||txBase>=1e9||txBase%10||!Number.isInteger(rxBase)||rxBase<=0||rxBase>=1e9||rxBase%10)reason='La base del piano RX/TX non è rappresentabile sulla griglia RadioFoundry.';
          else {
            // Fixed lookups inherit the ACTIVE control's CC (T3_CC_ANY).
            // A row with a different CC or TX pair must remain explicit.
            const sameCC=controls.every(e=>e.cc===base.cc),stored=[],covered=[];
            for(const e of entries){
              const tx=txBase+(e.channel-first)*source.step_hz,rx=tx+delta;
              if(!e.control&&sameCC&&e.cc===base.cc&&e.rx===rx&&e.tx===tx)covered.push(e);
              else stored.push(e);
            }
            planned={entries:stored,sites:siteIds,covered,fixedPlan:{planBaseHz:txBase,planFirstLcn:first,
              planSep:PLAN_STEPS.indexOf(source.step_hz),planSplitHz:Math.abs(delta),planTxLow:delta>=0,planNoLearn:choice.planNoLearn===true},
              planEvidence:{source,rx_base_hz:rxBase,tx_base_hz:txBase,first_lcn:first,step_hz:source.step_hz,
                tx_source:entries.every(e=>e.tx_source==='rx_placeholder')?'rx_placeholder':'selected_tx_pairs',
                cc_rule:'inherit_active_control',control_cc:sameCC?base.cc:null}};
            if(!fits(planned))reason='Piano ed eccezioni superano ancora i limiti di controlli, LCN o whitelist.';
          }
        }
      }
      if(strategy==='full'||strategy==='explicit'||strategy==='auto'&&fits(original)){
        if(planned){original.fixedPlan=planned.fixedPlan;original.planEvidence=planned.planEvidence;}
        else if(reason)warnings.push('Piano fisso assente: '+reason);
        return {profiles:[original],errors,warnings,strategy:strategy==='full'?'full':'explicit',sitePolicy:policy};
      }
      if(planned&&(fits(planned)||strategy==='plan'&&fitsTable(planned)))return {profiles:[planned],errors,warnings:[...warnings,
        'Piano fisso RX/TX applicato: '+planned.covered.length+' LCN coperti dalla formula; '+planned.entries.length+' voci esplicite. Controlli ed eccezioni restano in tabella. I grant su altri LCN possono essere risolti dalla stessa formula.',
        'Il piano non rende ricevute le frequenze previste. Con TX=RX lo split zero è solo un segnaposto RX-only.'],strategy:'plan',sitePolicy:policy};
      if(strategy==='plan')return {profiles:[original],errors:[...errors,reason||'Nessun controllo valido per il piano.'],warnings,strategy,sitePolicy:policy};
      warnings.push((reason||'Piano non applicabile.')+' Suddivisione in profili espliciti con passaggio manuale.');
    }
    const profiles=[],allControls=entries.filter(e=>e.control);
    if(!allControls.length)return {profiles:[],errors:[...errors,'Nessun controllo valido per i profili.'],warnings,strategy:'split',sitePolicy:policy};
    function combine(a,b){
      const rows=new Map();
      for(const row of [...a.entries,...b.entries]){
        const old=rows.get(row.channel);
        rows.set(row.channel,{...row,sites:[...new Set([...(old?.sites||[]),...row.sites])]});
      }
      return {entries:[...rows.values()].sort((a,b)=>Number(b.control)-Number(a.control)||a.channel-b.channel),
        sites:[...new Set([...a.sites,...b.sites])].sort((a,b)=>a-b),covered:[],fixedPlan:null};
    }
    // Pack whole sites first. A large site is divided into payload chunks,
    // repeating its programmed controls; no selected entry is discarded.
    const ordered=[...siteIds].sort((a,b)=>Number(entries.some(e=>e.control&&e.sites.includes(b)))-Number(entries.some(e=>e.control&&e.sites.includes(a)))||a-b);
    for(const site of ordered){
      const rows=entries.filter(e=>e.sites.includes(site)).map(e=>({...e,sites:[site]}));
      if(!rows.length)continue;
      let controls=rows.filter(e=>e.control),traffic=rows.filter(e=>!e.control);
      if(!controls.length){
        const borrowed=allControls[0],last=profiles[profiles.length-1];
        const sourceSite=borrowed.sites.find(s=>last?.sites.includes(s))??borrowed.sites[0];
        // A shared control is one usable reference, not a requirement to copy
        // every source site's identity into the borrowed profile's whitelist.
        controls=[{...borrowed,sites:[sourceSite]}];
        warnings.push('Site '+site+': controllo proprio non determinato; il profilo usa un controllo selezionato di un altro sito della stessa rete. Questo non conferma il controllo né la raggiungibilità del Site '+site+'.');
      }
      for(let c=0;c<controls.length;c+=LIMITS.runtimeControls){
        const refs=controls.slice(c,c+LIMITS.runtimeControls),room=LIMITS.runtimeTableChannels-refs.length;
        for(let t=0;t<Math.max(1,traffic.length);t+=room){
          const chunk=[...refs,...traffic.slice(t,t+room)],block={entries:chunk,sites:[...new Set([site,...refs.flatMap(e=>e.sites)])],covered:[],fixedPlan:null};
          const last=profiles[profiles.length-1],joined=last?combine(last,block):block;
          if(last&&fits(joined))profiles[profiles.length-1]=joined;else profiles.push(block);
        }
      }
    }
    warnings.push(profiles.length+' profili della stessa rete nella stessa zona: passaggio manuale. Nessun roaming automatico tra profili; la scansione RadioFoundry salta i canali trunk. Contatti e TGL restano condivisi.');
    return {profiles,errors,warnings,strategy:'split',sitePolicy:policy};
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
      if(!carriers.has(carrierKey))carriers.set(carrierKey,{site:row.site,rxHz:row.rxHz,txHz:row.txHz,tx_source:row.txSource,cc:resolved.cc,slots:new Set(),origins:[],mappings:[],color_code_sources:[]});
      const carrier=carriers.get(carrierKey);slots.forEach(n=>carrier.slots.add(n));carrier.origins.push(row.id);carrier.mappings.push({row_id:row.id,site:row.site,channel:row.channel,role:row.control!==row.original.control?(row.control?((p.protocol||p.model)==='CAPACITY_PLUS'?'rest':'control'):'traffic'):row.control?((p.protocol||p.model)==='CAPACITY_PLUS'?'reference':'control'):row.native_channels?.length?[...new Set(row.native_channels.map(n=>n.role))].sort().join('/'):'traffic',carrier_lcn:row.channel,native_channels:row.native_channels||[],rx_hz:row.rxHz,tx_hz:row.txHz,cc:resolved.cc,slots:[...slots],fallback_slots:[...slots],source:row.original});carrier.color_code_sources.push({row_id:row.id,...resolved});
      if(row.manual||row.control!==row.original.control||row.txSource==='manual'||Object.hasOwn(edits.get(row.id)||{},'colorCode')||Object.hasOwn(edits.get(row.id)||{},'slots'))corrections.push({row_id:row.id,original:row.original,selected:{channel:row.channel,rxHz:row.rxHz,txHz:row.txHz,tx_source:row.txSource,colorCode:resolved.cc,control:row.control,slots},source:'manual'});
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
    return {network:p.key,interpolation:choice.interpolation||null,name:networkName(p,choice),detected_name:detectedName(p),identifiers,mode:'conventional',network_kind:targetSupport(p).trunk?'trunk':'conventional',protocol:targetSupport(p).protocol,sites:[...wanted],carriers:[...carriers.values()].map(c=>({...c,slots:[...c.slots].sort()})),channels,corrections,omitted,talkgroups:tg.length,zones:Math.ceil(channels.length/LIMITS.zoneChannels),contacts:tg.length+radios.length,group_lists:refs.length>1?groups.length:0,errors,warnings};
  }
  // Capacity Plus uses a T3-shaped storage record in the experimental fork,
  // with an explicit protocol bit. Its MODEL/NET are inert placeholders.
  function capacityPlus(doc,p,choice,options){
    const wanted=new Set(choice.sites||p.sites.filter(s=>s.received).map(s=>s.site));
    const startChannels=doc.channels.length,startZones=doc.zones.length,startLists=doc.groupLists.length;
    const rejected=(p.talkgroups||[]).filter(r=>r.id<1||r.id>255);
    const safe={...p,talkgroups:(p.talkgroups||[]).filter(r=>r.id>=1&&r.id<=255),contacts:[]};
    const a=conventional(doc,safe,choice,{...options,privateContacts:false});
    doc.channels.length=startChannels;doc.zones.length=startZones;
    a.mode='capacity_plus';a.channels=[];a.zones=0;
    a.warnings=a.warnings.filter(w=>!w.startsWith('Export DMR convenzionale RX:'));
    for(const r of rejected)a.identifiers.excluded.push({id:r.id,reason:'TG fuori intervallo Capacity Plus nativo 1–255'});
    if(rejected.length)a.warnings.push(rejected.length+' TG fuori intervallo 1–255 esclusi dal codeplug nativo e mantenuti nel censimento.');
    if(options.privateContacts)a.warnings.push('Contatti privati esclusi: il target Capacity Plus sperimentale gestisce soltanto chiamate di gruppo.');
    if(wanted.size!==1)a.errors.push('Capacity Plus sperimentale è single-site: seleziona un solo sito. Linked Capacity Plus non supportato.');
    const selected=selectionRows(p,choice,wanted,[]).rows.filter(r=>r.enabled!==false);
    for(const row of selected)if((row.manual||row.channel_status==='candidate')&&!options.allowProvisional)a.errors.push('LCN candidato o modificato manualmente: abilita esplicitamente i dati provvisori.');
    const entries=[],lcns=new Set(),freqs=new Set();
    for(const c of a.carriers){
      const numbers=[...new Set(c.mappings.map(m=>m.channel).filter(n=>n!==null))];
      if(numbers.length!==1||!Number.isInteger(numbers[0])||numbers[0]<1||numbers[0]>8){a.errors.push('Completa il LCN fisico 1–8 per ogni ripetitore, senza usare gli LSN. RX '+c.rxHz/1e6);continue;}
      const chan=numbers[0];
      if(lcns.has(chan)||freqs.has(c.rxHz)){a.errors.push('LCN o frequenza RX duplicati nel sito: completa una sola mappatura coerente per ripetitore.');continue;}
      lcns.add(chan);freqs.add(c.rxHz);
      entries.push({control:c.origins.some(id=>selected.find(r=>r.id===id)?.control),chan,rxHz:freq(c.rxHz),txHz:freq(c.txHz),cc:c.cc});
    }
    if(entries.length>8)a.errors.push('Il target ammette al massimo otto ripetitori.');
    if(!entries.some(e=>e.control))a.errors.push('Marca almeno un ripetitore come controllo/seme della ricerca del rest channel.');
    const id='cap_'+Array.from(p.key,c=>c.codePointAt(0).toString(16)).join('_')+'_s'+[...wanted][0],master=entries.find(e=>e.control);
    const calls={allCalls:false,emergencyAny:false,followAll:options.monitor!==false,privateCalls:false};
    if(!a.identifiers.tg.length&&!calls.followAll)a.errors.push('Nessun TG 1–255: abilita il monitor di tutti i gruppi o completa i TG.');
    doc.radioFoundry.systems.push({id,type:'T3',name:networkName(p,choice),transmit:false,ownId:0,authenticates:false,sharing:'off',settings:{
      model:0,net:0,category:'a',colorCode:master?.cc??1,capPlus:true,capPlusTx:false,dialGroups:false,...calls,
      learnSystem:false,registerTalkgroups:false,acceptAls:false,acceptKill:false,acceptStun:false,ipGateway:false,noRoaming:true,
      planBaseHz:0,planFirstLcn:0,planSep:0,planSplitHz:0,planTxLow:false,planNoLearn:false,sites:[]},entries});
    const refs=doc.contacts.filter(c=>c.dmr.id.startsWith('conv_'+Array.from(p.key,c=>c.codePointAt(0).toString(16)).join('_')+'_g'));
    const bindings=calls.followAll?[{}]:doc.groupLists.slice(startLists).map(g=>({groupList:g.id,contact:g.contacts[0]}));
    if(!bindings.length&&refs.length)bindings.push({contact:refs[0].dmr.id});
    const channelIds=[];
    for(const [i,binding] of bindings.entries()){
      const cid=id+'_ch'+i;channelIds.push(cid);
      doc.channels.push({dmr:{id:cid,name:name(networkName(p,choice)+(calls.followAll?' ALL':' TG '+(i+1))),rxFrequency:master?.rxHz,txFrequency:master?.txHz,
        rxOnly:true,power:'Min',timeSlot:'TS1',colorCode:master?.cc??1,...binding,radioFoundry:{mode:'T3',system:id,transmit:false,acceptInvalidCrc:false}}});
    }
    doc.zones.push({id:id+'_zone',name:networkName(p,choice),A:channelIds,B:[]});
    a.channels=channelIds;a.zones=1;a.entries=entries;a.calls=calls;a.storage_identity={model:0,net:0,source:'inactive_storage_placeholder_not_observed_net'};
    a.warnings.push('Target sperimentale: seguimento rest channel su un solo sito. NET/MODEL del contenitore T3 sono segnaposto inattivi, non identità Motorola ricavate dai log.');
    a.warnings.push('Usa firmware e editor DM32-nxdn-p25 compatibili con capPlus. Capsule+ main e RadioFoundry standard verificati non implementano questa opzione. RAS, Linked Capacity Plus, dati, emergenze e chiamate private non sono coperti. Nessuna prova hardware eseguita.');
    a.warnings.push('TX, PTT Capacity Plus, autenticazione, registrazione, roaming Tier III e numerazione ETSI dei gruppi disabilitati. TX=RX è solo un segnaposto in sola ricezione.');
    return a;
  }
  // One portable trunk model for all vendors. Target capability is separate
  // from protocol identity: a conventional RF fallback never changes a network to Tier II.
  function trunkCatalog(profile,selections,audit,options){
    return audit.filter(a=>targetSupport(profile.networks.find(p=>p.key===a.network)).trunk).map(a=>{
      const p=profile.networks.find(p=>p.key===a.network),choice=selections.find(c=>c.key===p.key),support=targetSupport(p,choice);
      const sites=new Set(a.sites||[]),tg=a.identifiers?.tg||[];
      return {key:p.key,name:a.name,detected_name:a.detected_name,protocol:support.protocol,brand:p.brand,
        model:MODELS.includes(p.model)?p.model:null,network_id:support.protocol!=='CAPACITY_PLUS'&&Number.isInteger(p.network_id)?p.network_id:null,
        capture_group:support.protocol==='CAPACITY_PLUS'?(p.capture_group??p.network_id??p.key.split(':').slice(1).join(':')):null,
        identity_scope:support.protocol==='CAPACITY_PLUS'||!Number.isInteger(p.network_id)?'capture_group':'observed_network',numbering:support.numbering,native_numbering:support.nativeNumbering,
        sites:p.sites.filter(s=>sites.has(s.site)),
        entries:a.mode==='tier3'?(a.entries||[]).map(e=>({channel:e.channel,role:e.control?'control':'traffic',sites:e.sites,rx_hz:e.rx,tx_hz:e.tx,cc:e.cc,tx_source:e.tx_source,origins:e.origins})):(a.carriers||[]).flatMap(c=>c.mappings),
        talkgroups:tg,contacts:a.identifiers?.radios||[],
        talkgroup_lists:Array.from({length:Math.ceil(tg.length/32)},(_,i)=>({name:a.name+' TG '+(i+1),talkgroups:tg.slice(i*32,(i+1)*32).map(r=>r.id)})),
        frequency_plan:p.frequency_plan??null,interpolation:choice.interpolation??null,
        receive_options:a.calls||{allCalls:true,emergencyAny:true,followAll:options.monitor!==false,privateCalls:true,...choice.calls},
        target:{name:a.mode==='capacity_plus'?'DM32-nxdn-p25 Capacity Plus sperimentale':'RadioFoundry',native_trunk_supported:support.nativeTrunk,export_mode:a.mode==='capacity_plus'?'capacity_plus_native':support.nativeTrunk?'tier3':support.supported?'fixed_channel_fallback':'unsupported',reason:support.reason},
        errors:a.errors||[]};
    });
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
      if(choice.motorolaMode!==undefined&&!['fallback','experimental'].includes(choice.motorolaMode)){errors.push(p.key+': target Motorola non valido.');continue;}
      const support=targetSupport(p,choice);
      if(!support.supported){
        errors.push(p.key+': '+support.reason);unsupported.push({network:p.key,protocol:support.protocol,reason:support.reason});
        audit.push({network:p.key,protocol:support.protocol,exportable:false,reason:support.reason,selection:choice});continue;
      }
      if(support.mode==='capacity_plus'){
        const result=capacityPlus(doc,p,choice,options);audit.push(result);
        errors.push(...result.errors.map(e=>p.key+': '+e));warnings.push(...result.warnings.map(w=>p.key+': '+w));continue;
      }
      if(support.mode==='conventional'){
        const result=conventional(doc,p,choice,options);audit.push(result);
        errors.push(...result.errors.map(e=>p.key+': '+e));warnings.push(...result.warnings.map(w=>p.key+': '+w));continue;
      }
      if(!Number.isInteger(p.network_id)||p.network_id<0||p.network_id>[511,127,15,3][MODELS.indexOf(p.model)])localErrors.push('Network ID fuori dal range del modello.');
      const wanted=new Set(choice.sites||p.sites.filter(s=>s.received).map(s=>s.site));
      const sites=p.sites.filter(s=>wanted.has(s.site));
      if(!sites.length||sites.length!==wanted.size)localErrors.push('Selezione dei siti vuota o non valida.');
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
      function add(channel,rx,tx,resolved,control,origin,txSource,site){
        const {cc,source}=resolved;
        if(!Number.isInteger(channel)||channel<1||channel>4094||!Number.isInteger(rx)||rx<=0){localErrors.push('LCN o frequenza non determinati: '+origin);return;}
        if(rx%10!==0){localErrors.push('Frequenza fuori dalla griglia RadioFoundry di 10 Hz: '+origin);return;}
        if(!Number.isInteger(tx)||tx<=0||tx%10!==0){localErrors.push('TX MHz mancante o fuori griglia 10 Hz: '+origin);return;}
        if(!Number.isInteger(cc)||cc<0||cc>15){localErrors.push('Color Code non determinato: '+origin+'. Imposta un CC esplicito.');return;}
        const old=table.get(channel);
        if(old&&(old.rx!==rx||old.tx!==tx||old.cc!==cc)){localErrors.push('LCN '+channel+' riutilizzato con frequenza/CC diversi: seleziona un sottoinsieme coerente di siti.');return;}
        if(old&&old.control!==control){localErrors.push('Ruolo controllo/traffico in conflitto per LCN '+channel+'. Uniforma le righe dello stesso LCN.');return;}
        table.set(channel,{channel,rx,tx,tx_source:txSource,cc,control,sites:[...new Set([...(old?.sites||[]),site])],origins:[...(old?.origins||[]),origin],color_code_sources:[...(old?.color_code_sources||[]),{origin,source,cc}]});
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
        add(row.channel,row.rxHz,row.txHz,resolved,row.control,origin,row.txSource,row.site);
      }
      const entries=[...table.values()].sort((a,b)=>Number(b.control)-Number(a.control)||a.channel-b.channel);
      if(!entries.some(e=>e.control))localErrors.push('Nessun controllo valido.');
      const calls={allCalls:true,emergencyAny:true,followAll:options.monitor!==false,privateCalls:true,...choice.calls};
      if(choice.calls!==undefined&&(!choice.calls||typeof choice.calls!=='object'||Array.isArray(choice.calls)||Object.entries(choice.calls).some(([k,v])=>!['allCalls','emergencyAny','followAll','privateCalls'].includes(k)||typeof v!=='boolean')))localErrors.push('Opzioni chiamate non valide: usa valori booleani.');
      if(choice.planNoLearn!==undefined&&typeof choice.planNoLearn!=='boolean')localErrors.push('Opzione apprendimento del piano non valida.');
      const layout=tier3Layout(p,choice,entries,sites,options);
      if(choice.planNoLearn===true&&layout.profiles.some(part=>!part.fixedPlan))localErrors.push('Non imparare i canali richiede un piano fisso valido e accettato.');
      localErrors.push(...layout.errors);localWarnings.push(...layout.warnings);
      for(const part of layout.profiles){
        if(part.entries.length>LIMITS.runtimeTableChannels&&layout.strategy!=='full')localErrors.push('Il firmware corrente carica 8 mappature esplicite. Usa il piano, i profili oppure la tabella completa per l’editor.');
        part.runtime_table={limit:LIMITS.runtimeTableChannels,loaded_lcns:part.entries.slice(0,LIMITS.runtimeTableChannels).map(e=>e.channel),stored_only_lcns:part.entries.slice(LIMITS.runtimeTableChannels).map(e=>e.channel)};
        const loadedControls=part.entries.slice(0,LIMITS.runtimeTableChannels).filter(e=>e.control).slice(0,LIMITS.runtimeControls);
        part.runtime_table.loaded_control_lcns=loadedControls.map(e=>e.channel);
        part.runtime_table.stored_only_control_lcns=part.entries.filter(e=>e.control&&!loadedControls.includes(e)).map(e=>e.channel);
        if(part.runtime_table.stored_only_control_lcns.length)localWarnings.push('Tutti i controlli sono salvati. Il firmware corrente cerca solo i primi 4 controlli nelle prime 8 mappature; controlli oltre la ricerca programmata: '+part.runtime_table.stored_only_control_lcns.join(', ')+'. Nessuna suddivisione obbligatoria.');
        if(part.runtime_table.stored_only_lcns.length)localWarnings.push('Tabella completa salvata: '+part.entries.length+' LCN nello stesso sistema. Il firmware corrente carica solo le prime 8 mappature esplicite; LCN solo memorizzati oltre la tabella: '+part.runtime_table.stored_only_lcns.join(', ')+'. Per seguirli servono un piano, apprendimento via radio o firmware con tabella estesa.');
        if(layout.sitePolicy!=='any'&&part.sites.length>LIMITS.sites)localErrors.push('La whitelist RadioFoundry ammette al massimo 8 siti; scegli whitelist aperta o suddivisione in profili.');
        if(!part.entries.some(e=>e.control))localErrors.push('Profilo senza controllo valido.');
      }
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
      if(!references.length&&!calls.followAll)localErrors.push('Nessun TG disponibile: abilita il monitor di tutti i TG o completa il censimento.');
      const lists=[];
      for(let i=0;i<references.length;i+=LIMITS.groupMembers){
        const members=references.slice(i,i+LIMITS.groupMembers),id=systemId+'_grp'+(i/LIMITS.groupMembers+1);
        doc.groupLists.push({id,name:name(prefix+' TG '+(i/LIMITS.groupMembers+1)),contacts:members});
        lists.push({id,members});
      }
      const channelRefs=[];
      layout.profiles.forEach((part,index)=>{
        const partitioned=layout.profiles.length>1,partId=systemId+(partitioned?'_p'+(index+1):''),partName=partitioned?partitionName(networkName(p,choice),index+1):networkName(p,choice);
        part.id=partId;part.name=partName;
        const base=part.entries.find(e=>e.control);
        function channel(suffix,groupList,contact){
          if(!base)return;
          const id=partId+'_ch'+channelRefs.length;
          doc.channels.push({dmr:{id,name:name(prefix+(partitioned?' P'+(index+1):'')+' '+suffix),rxFrequency:freq(base.rx),txFrequency:freq(base.tx),rxOnly:true,power:'Min',timeSlot:'TS1',colorCode:base.cc,
            ...(groupList?{groupList}:{}),...(contact?{contact}:{}),radioFoundry:{mode:'T3',system:partId,transmit:false,acceptInvalidCrc:false}}});
          channelRefs.push(id);
        }
        if(calls.followAll||!references.length)channel('ALL');
        lists.forEach((g,i)=>channel('TG '+(i+1),g.id,g.members[0]));
        doc.radioFoundry.systems.push({id:partId,type:'T3',name:partName,transmit:false,ownId:0,authenticates:false,sharing:'off',settings:{
          model:MODELS.indexOf(p.model),net:p.network_id,category,colorCode:base?.cc??1,...calls,
          registerTalkgroups:false,learnSystem:false,acceptAls:false,acceptKill:false,acceptStun:false,noRoaming:false,ipGateway:false,planBaseHz:0,planFirstLcn:0,planSep:0,planSplitHz:0,planTxLow:false,planNoLearn:false,
          ...(part.fixedPlan?{...part.fixedPlan,planBaseHz:freq(part.fixedPlan.planBaseHz),planSplitHz:freq(part.fixedPlan.planSplitHz)}:{}),sites:layout.sitePolicy==='any'?[]:part.sites},
          entries:part.entries.map(e=>({control:e.control,chan:e.channel,rxHz:freq(e.rx),txHz:freq(e.tx),cc:e.cc}))});
      });
      // Equivalent profiles share contacts, lists and one network zone.
      for(let i=0;i<channelRefs.length;i+=LIMITS.zoneChannels)doc.zones.push({id:systemId+'_zone'+i,name:i===0?networkName(p,choice):name(Array.from(networkName(p,choice)).slice(0,12).join('')+' '+(i/LIMITS.zoneChannels+1)),A:channelRefs.slice(i,i+LIMITS.zoneChannels),B:[]});
      localWarnings.push('Solo ascolto: registrazione/TX e RoIP disabilitati. TX sempre valorizzata; TX=RX è un segnaposto, non un uplink rilevato. K/PSN non ricavati dai log.');
      audit.push({network:p.key,interpolation:choice.interpolation||null,name:networkName(p,choice),detected_name:detectedName(p),identifiers,mode:'tier3',calls,system_strategy:layout.strategy,site_policy:layout.sitePolicy,profiles:layout.profiles,sites:sites.map(s=>s.site),category,par:{source:manualPar?'manual':'observed',override:manualPar?choice.par:null,observations:sites.map(s=>({site:s.site,access:s.access||[]}))},corrections,entries,omitted,contacts:tg.length+radios.length,group_lists:Math.ceil(references.length/32),errors:localErrors,warnings:localWarnings});
      errors.push(...localErrors.map(s=>p.key+': '+s));warnings.push(...localWarnings.map(s=>p.key+': '+s));
    }
    const storedEntries=doc.radioFoundry.systems.reduce((n,s)=>n+s.entries.length,0);
    if(storedEntries>LIMITS.storedSystemEntries)errors.push('Il formato RadioFoundry ammette 256 voci di sistema complessive nel codeplug, non 8 LCN per rete.');
    const runtimeControlsComplete=audit.every(a=>(a.profiles||[]).every(p=>!p.runtime_table.stored_only_control_lcns.length));
    const runtimeTableComplete=audit.every(a=>(a.profiles||[]).every(p=>!p.runtime_table.stored_only_lcns.length));
    if(doc.radioFoundry.systems.length>LIMITS.systems)errors.push('RadioFoundry esegue al massimo 8 sistemi Tier III.');
    for(const [key,limit,label] of [['contacts',LIMITS.contacts,'contatti'],['groupLists',LIMITS.groupLists,'liste TG'],['channels',LIMITS.channels,'canali'],['zones',LIMITS.zones,'zone']])if(doc[key].length>limit)errors.push('Limite RadioFoundry '+label+': '+doc[key].length+' > '+limit+'. Nessun troncamento automatico.');
    return {ready:!errors.length,runtime_table_complete:runtimeTableComplete,runtime_controls_complete:runtimeControlsComplete,runtime_compatible:runtimeTableComplete&&runtimeControlsComplete,trunk_networks:trunkCatalog(profile,selections,audit,options),errors,warnings,audit,unsupported,merge_options:{allowSystemPartitions:audit.some(a=>(a.profiles||[]).length>1)},document:errors.length?null:doc,yaml:errors.length?null:'# DMRAnalyzer · RadioFoundry · SOLO ASCOLTO\n'+yaml(doc)+'\n'};
  }
  function instructions(result){
    if(!result.ready)throw Error('Completa e verifica la selezione prima di generare le istruzioni.');
    const md=s=>String(s??'').replace(/[\r\n]/g,' ').replace(/\|/g,'\\|');
    const lines=['# Aggiunta manuale in RadioFoundry','','Salva una copia del codeplug aperto. Aggiungi le voci seguenti senza sostituire le tabelle esistenti. Le nuove reti e i nuovi canali sono in sola ricezione. TX=RX è un segnaposto quando l’uplink non è noto.',''];
    for(const a of result.audit){
      lines.push('## '+md(a.name),'','Identità acquisita: '+md(a.network)+'. Nome rilevato: '+md(a.detected_name)+'.','');
      if(a.mode==='tier3'){
        if(a.profiles.length>1)lines.push('Crea **'+a.profiles.length+' profili della stessa rete**, con MODEL/NET/categoria invariati e contatti/TGL condivisi. Metti i canali nella stessa zona. **Passaggio manuale fra profili**: nessun roaming automatico; la scansione salta i canali trunk.','');
        for(const part of a.profiles){
          lines.push('### '+md(part.name),'','Crea un sistema **Tier III**, categoria **'+a.category.toUpperCase()+'**, siti **'+(a.site_policy==='any'?'qualsiasi sito: lista vuota':part.sites.join(', '))+'**. Disattiva trasmissione, autenticazione e registrazione TG. Conserva l’ID proprio della radio già presente nella base.','');
          lines.push('Chiamate: '+[['allCalls','Segui le chiamate a tutti'],['emergencyAny','Segui le emergenze su ogni gruppo'],['followAll','Segui tutti i gruppi'],['privateCalls','Ricevi chiamate private']].map(([key,label])=>label+' **'+(a.calls[key]?'Sì':'No')+'**').join('; ')+'.','');
          if(part.fixedPlan){
            const f=part.fixedPlan,e=part.planEvidence;
            lines.push('Imposta il piano fisso prima dei canali:','',
              '- Primo LCN: **'+f.planFirstLcn+'**.',
              '- Base **TX** del piano: **'+(f.planBaseHz/1e6).toFixed(5)+' MHz**; RX corrispondente: **'+(e.rx_base_hz/1e6).toFixed(5)+' MHz**.',
              '- Passo: **'+e.step_hz/1000+' kHz** (codice '+f.planSep+').',
              '- Split: **'+(f.planSplitHz/1e6).toFixed(5)+' MHz**; TX sotto RX: **'+(f.planTxLow?'Sì':'No')+'**.',
              '- Non imparare i canali dal controllo: **'+(f.planNoLearn?'Sì':'No')+'**.',
              '- TX=RX e split zero sono segnaposto RX-only quando l’uplink non è noto. Il piano non rende ricevute le frequenze previste.',
              '- I seguenti '+part.covered.length+' LCN sono risolti dal piano: **'+part.covered.map(e=>e.channel).join(', ')+'**. Non aggiungerli di nuovo alla tabella esplicita.','');
          }
          if(!part.fixedPlan)lines.push('Piano fisso **assente**: lascia vuota la frequenza TX iniziale. Primo LCN, spaziatura, split, verso e blocco apprendimento sono esportati esplicitamente come valori inattivi (0, 0, 0 MHz, No, No). Non inventare un piano dai soli numeri LCN.','');
          if(part.runtime_table.stored_only_control_lcns.length)lines.push('**Controlli salvati oltre la ricerca firmware**: '+part.runtime_table.stored_only_control_lcns.join(', ')+'. Il codeplug conserva tutte le spunte; il firmware corrente programma solo i primi quattro controlli nelle prime otto mappature.','');
          if(part.runtime_table.stored_only_lcns.length)lines.push('**Tabella completa per il formato editor**: tutte le voci seguenti sono salvate. Il firmware corrente carica solo le prime 8 mappature esplicite; i LCN '+part.runtime_table.stored_only_lcns.join(', ')+' restano memorizzati oltre tale tabella. Non sono automaticamente seguiti senza piano, apprendimento o firmware esteso.','');
          lines.push('Tabella esplicita: controllo = casella spuntata; traffico = casella vuota. Tutti i controlli selezionati sono salvati; il firmware corrente ne cerca quattro. Il formato ammette 256 voci di sistema complessive; il firmware corrente ne carica 8 per sistema. Usa gli LCN senza raddoppiarli per gli slot.','',
            '| LCN | Controllo | RX MHz | TX MHz | CC | Origine TX |','| --- | --- | --- | --- | --- | --- |');
          part.entries.forEach(e=>lines.push('| '+[e.channel,e.control?'Sì':'No',(e.rx/1e6).toFixed(5),(e.tx/1e6).toFixed(5),e.cc,e.tx_source==='manual'?'Manuale':'Segnaposto RX'].join(' | ')+' |'));
          if(part.covered.length){
            lines.push('','Riepilogo dei canali coperti dal piano (non sono voci da aggiungere alla tabella):','','| LCN | RX MHz | TX MHz | CC ereditato |','| --- | --- | --- | --- |');
            part.covered.forEach(e=>lines.push('| '+[e.channel,(e.rx/1e6).toFixed(5),(e.tx/1e6).toFixed(5),e.cc].join(' | ')+' |'));
          }
          lines.push('');
        }
      }else if(a.mode==='capacity_plus'){
        lines.push('Sistema **Capacity Plus nativo sperimentale**, un solo sito. Nel contenitore T3 attiva **Motorola Capacity Plus**, lascia **PTT Capacity Plus disabilitato**, TX disattiva, gruppi ETSI disattivi, niente registrazione/roaming Tier III. NET/MODEL sono segnaposto inattivi, non identità rilevate.','', '| LCN fisico | Ricerca rest | RX MHz | TX MHz | CC |','| --- | --- | --- | --- | --- |');
        a.entries.forEach(e=>lines.push('| '+[e.chan,e.control?'Sì':'No',e.rxHz,e.txHz,e.cc].join(' | ')+' |'));
        lines.push('', 'Usa il firmware/editor DM32-nxdn-p25 compatibile con il flag capPlus, non RadioFoundry standard o Capsule+ main. TG 1–255; Linked Capacity Plus e RAS non coperti.','');
      }else{
        if(a.network_kind==='trunk')lines.push('Rete **trunk '+md(a.protocol)+'**, conservata in Trunk_Networks.json con siti, ruoli e numerazione originale. RadioFoundry non dispone di questo tipo trunk nativo: il seguente import è un ripiego a frequenze fisse, non una conversione in Tier III.','');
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
