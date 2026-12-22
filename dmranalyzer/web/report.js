'use strict';
const D = REPORT.data;
const FILES = REPORT.files;
const $ = id => document.getElementById(id);
const count = n => Number(n).toLocaleString('it-IT');
let current = D.networks[0];
function node(tag, text, props = {}) { const n = document.createElement(tag); if (text !== undefined) n.textContent = text; Object.assign(n, props); return n; }
function badge(t) { return node('span', '[' + t + ']', {className: 'tag ' + t}); }
function cell(row, value) { const td = node('td'); if (value instanceof Node) td.append(value); else td.textContent = value; row.append(td); }
function table(headers, rows) {
  const t = node('table'), head = node('thead'), hr = node('tr'), body = node('tbody');
  headers.forEach(h => hr.append(node('th', h))); head.append(hr);
  rows.forEach(r => { const tr = node('tr'); r.forEach(v => cell(tr, v)); body.append(tr); }); t.append(head, body); return t;
}
function limitRecords(container, records){
  if(!container)return;
  container.classList.toggle('records-scroll',records>20);
  container.dataset.recordCount=records;
  if(records>20){container.tabIndex=0;container.setAttribute('role','region');container.setAttribute('aria-label','Elenco scorrevole, '+records+' record');}
  else{container.removeAttribute('tabindex');container.removeAttribute('role');container.removeAttribute('aria-label');}
}
function updateRecordLimits(){
  document.querySelectorAll('.scroll > table').forEach(t=>limitRecords(t.parentElement,Array.from(t.tBodies).reduce((n,b)=>n+b.rows.length,0)));
}
function channel(n) { return n.channel === null ? '?' : String(n.channel) + (n.channel_status === 'candidate' ? '*' : ''); }
function colorCode(n) { return n.cc == null ? (n.cc_status==='conflict'?'discordante':'non determinato') : String(n.cc)+(n.cc_status==='candidate'?' (proposto)':''); }
function isTetra(net=current){return net.protocol==='TETRA';}
function siteName(value){const n=typeof value==='object'?value:current.nodes.find(n=>n.site===Number(value));return n?(isTetra()?n.site_label:'Site '+n.site):String(value);}
function sourceNodes() { return current.nodes.filter(n => n.received || (isTetra() && n.identity_observed)); }
function identityLabel(net) { return net.protocol==='TETRA'?'MCC '+net.mcc+' / MNC '+net.mnc:net.protocol==='TIER_II'?'Portante '+net.nodes[0].freq_mhz+' MHz CC '+net.nodes[0].cc:net.key==='UNASSIGNED'?'Non attribuiti':(net.model === 'CAPACITY_PLUS' ? 'Gruppo ' : 'NET ') + net.network + ' / ' + net.model + (net.inventory_only?' · dichiarata':''); }
function chooseSite(value) { $('focus').value = String(value); drawGraph(value); details(value); if($('identifier-site').querySelector('option[value="'+value+'"]')){$('identifier-site').value=String(value);identifierPage=0;renderIdentifiers();} limitRecords($('detail'),value==='all'?sourceNodes().length:1);updateRecordLimits(); }
function selectNetwork() {
  current = D.networks.find(n => n.key === $('network').value) || D.networks[0];
  $('title').textContent = current.brand + ' · ' + identityLabel(current);
  const cs=current.census?.summary||{};
  const metrics = isTetra()?[[current.nodes.filter(n=>n.la!==null).length,'identità di cella con LA'],[current.nodes.filter(n=>n.tag==='R').length,'catture identificate [R]'],[current.edges.length,'relazioni Neighbor dirette'],[count(current.tetra.unique_events_per_file),'eventi distinti per file']]:current.protocol==='TIER_II'?[[1,'portante locale candidata'],[current.nodes[0].cc,'Color Code ricevuto'],[cs.talkgroups||0,'TG censiti'],[cs.radio_ids||0,'radio ID in inventario']]:current.inventory_only?[[cs.radio_ids||0,'radio ID'],[cs.talkgroups||0,'talkgroup'],[cs.all_calls||0,'All Call rilevate'],[cs.unknown_destinations||0,'destinazioni incerte']]:[[current.nodes.length, 'siti censiti'], [current.nodes.filter(n => n.tag === 'R').length + ' [R]', 'siti su frequenza ricevuta'], [current.edges.length, 'annunci diretti fra siti'], [count(current.edges.reduce((a,e) => a+e.count, 0)), 'annunci Neighbor (vedi integrità)']];
  $('metrics').replaceChildren(...metrics.map(([value, label]) => { const card = node('div', undefined, {className:'metric'}); card.append(node('strong',value), node('span',label)); return card; }));
  $('warnings').replaceChildren(...current.warnings.map(w => node('div',w,{className:'notice'})));
  limitRecords($('warnings'),current.warnings.length);
  $('focus').replaceChildren(node('option','Tutti gli annunci',{value:'all'}), ...current.nodes.map(n => node('option',siteName(n)+' ['+n.tag+']',{value:String(n.site)})));
  const p = current.plan;
  $('plan').textContent = isTetra()?'Portante TETRA: RX = banda × 100 MHz + portante × 25 kHz + offset. [P] usa banda/offset della sorgente se l’estensione non è stampata; TX non determinata.':p ? 'Piano ' + (p.origin === 'user' ? 'manuale' : 'inferito da ' + p.anchor_count + ' ancore') + ': RX MHz = ' + (p.base_hz/1e6).toFixed(5) + ' + (LCN − ' + p.first_lcn + ') × ' + (p.step_hz/1e6).toFixed(5) + '. Le frequenze non ricevute restano [P].' : 'Nessun piano coerente determinato: nessuna frequenza viene inventata per i canali non mappati.';
  $('sites').closest('table').querySelectorAll('th')[0].textContent=isTetra()?'Cella (LA / portante)':'Site';
  $('sites').closest('table').querySelectorAll('th')[1].textContent=isTetra()?'Portante principale':'LCN controllo / LCN*';
  $('matrix-note').textContent=isTetra()?'Riga = sorgente osservata; colonna = Neighbor. Conteggio di record PASSED del logger, senza CRC ricalcolato. CELL è locale alla sorgente.':'Riga = sorgente ricevuta. Colonna = Neighbor. Il numero indica le osservazioni; la verifica CRC dipende dalla relativa evidenza. — significa non osservato.';
  $('tetra-panel').hidden=!isTetra();
  if(isTetra())renderTetra();
  configureIdentifiers();renderTable(); renderMatrix(); renderTraffic(); chooseSite('all');
}
function renderTable() {
  const filter = $('filter').value;
  $('sites').replaceChildren(...current.nodes.filter(n => filter === 'all' || n.tag === filter).map(n => {
    const row = node('tr'); row.dataset.site = String(n.site); row.tabIndex = 0;
    [siteName(n), channel(n), n.freq_mhz, badge(n.tag), colorCode(n), n.announced_by.map(siteName).join(', ') || '—'].forEach(v => cell(row,v));
    row.onclick = () => chooseSite(n.site); row.onkeydown = e => { if (e.key === 'Enter') chooseSite(n.site); }; return row;
  }));
  updateRecordLimits();
}
function details(value) {
  const box = $('detail'); box.replaceChildren();
  if(isTetra()){tetraDetails(value,box);return;}
  if (value === 'all') {
    if(current.inventory_only){$('detail-title').textContent='Censimento senza topologia verificata';box.append(node('p','Gli identificativi sono consultabili qui sotto in vista ALL o per sito. Le associazioni dichiarate dall’utente non attestano un controllo ricevuto.'));return;}
    $('detail-title').textContent = 'Siti ricevuti';
    sourceNodes().forEach(n => { const p=node('p'); p.append(node('b','Site '+n.site+' · '+n.freq_mhz+' MHz '),badge(n.tag),node('br'),node('span','LCN '+channel(n)+' · CC '+(n.cc===null?'?':n.cc)+' · '+n.outgoing.length+' Neighbor distinti')); box.append(p); });
    box.append(node('p','I siti soltanto annunciati non hanno Neighbor in uscita acquisiti. Gli annunci non vengono resi reciproci per ipotesi.',{className:'dim'})); return;
  }
  const n = current.nodes.find(n => n.site === Number(value));
  $('detail-title').textContent = 'Site ' + n.site;
  const summary=node('p'); summary.append(badge(n.tag),node('b',' '+n.freq_mhz+' MHz'),node('br'),node('span','LCN '+channel(n)+' · Color Code '+colorCode(n)));
  box.append(summary,node('p','Annunciato da: '+(n.announced_by.join(', ')||'nessuno osservato')),node('h3','Neighbor annunciati dal sito'));
  const edges=current.edges.filter(e=>e.source===n.site);
  if (!edges.length) box.append(node('p',n.received?'Nessun annuncio valido osservato nella cattura.':'Non acquisiti: questo controllo non è stato ricevuto.',{className:'dim'}));
  else { const wrap=node('div',undefined,{className:'scroll'}); wrap.append(table(['Site','LCN annunciato','Rest LSN','RX MHz','Stato'],edges.map(e=>[e.destination,e.channel===null?'?':e.channel,(e.lsns||[]).join(', ')||'—',e.freq_mhz,badge(e.tag)]))); box.append(wrap); }
  if(n.channel_type) box.append(node('p','Tipo: '+n.channel_type));
  if(n.received_frequencies.length>1) box.append(node('p','Frequenze ricevute: '+n.received_frequencies.map(f=>(f/1e6).toFixed(5)).join(', ')+' MHz'));
}
function renderMatrix() {
  if(!current.nodes.length){$('matrix').replaceChildren(node('p','Nessuna matrice Neighbor verificata per questo gruppo.'));limitRecords($('matrix'),0);return;}
  const heads=['Sorgente ↓ / Neighbor →',...current.nodes.map(n=>isTetra()?'LA '+(n.la??'?')+' / C '+(n.carrier??'?'):n.site)];
  $('matrix').replaceChildren(table(heads,sourceNodes().map(src=>[siteName(src),...current.nodes.map(dst=>{const edge=current.edges.find(e=>e.source===src.site&&e.destination===dst.site);return edge?count(edge.count):'—';})])));
  updateRecordLimits();
}
function channelOrigin(t) {
  const status=t.status||'';
  if(status.startsWith('capacity_max_open'))return 'Capacity Max Open';
  if(status.startsWith('capacity_max_advantage'))return 'Capacity Max Advantage';
  if(status.startsWith('standard_grant'))return 'Grant ETSI';
  if(status==='received_frequency_plan_lcn')return 'RX ricevuta / LCN da piano';
  if(status==='traffic_grant_payload_correlation')return 'Correlazione grant / traffico';
  if(status.startsWith('ras_correlated'))return 'RAS correlato (CRC standard non verificato)';
  if(status.startsWith('logger_grant'))return 'Annuncio logger ripetuto';
  return current.protocol==='CONNECT_PLUS'?'Connect Plus Voice User':'Capacity Plus';
}
function renderTraffic() {
  const rows=current.channels||current.traffic;
  if (!rows.length) { $('traffic').replaceChildren(node('p','Nessun canale annunciato interpretabile nella cattura.'));limitRecords($('traffic'),0); return; }
  $('traffic').replaceChildren(table(['Site sorgente','LCN','LSN','TS','Ruolo','RX ricevuta/piano/mappa','CC','Stato','Messaggi','Origine'],rows.map(t=>[t.site,t.channel,t.lsn||'—',t.timeslot||(t.timeslots||[]).join(', ')||'—',t.role||'traffic',t.freq_mhz,colorCode(t),badge(t.tag),t.count,channelOrigin(t)])));
  updateRecordLimits();
}
function drawGraph(value) {
  if(current.protocol==='TIER_II'){$('graph').replaceChildren(node('p','Portante locale '+current.nodes[0].freq_mhz+' MHz, CC '+current.nodes[0].cc+'. Nessuna topologia trunk attribuita.'));return;}
  if(!current.nodes.length){$('graph').replaceChildren(node('p','Nessuna topologia verificata. I dati disponibili sono nel censimento degli identificativi.'));return;}
  const svgNS='http://www.w3.org/2000/svg';
  function s(tag,props={}){const n=document.createElementNS(svgNS,tag);Object.entries(props).forEach(([k,v])=>n.setAttribute(k,v));return n;}
  let visible=current.nodes;
  if(visible.length>60){
    const ids=value==='all'?new Set(sourceNodes().slice(0,3).map(n=>n.site)):new Set([Number(value)]);
    current.edges.forEach(e=>{if(ids.has(e.source)||ids.has(e.destination)){ids.add(e.source);ids.add(e.destination);}});
    visible=current.nodes.filter(n=>ids.has(n.site)).slice(0,60);
  }
  const pos=new Map();visible.forEach((n,i)=>{const a=-Math.PI/2+2*Math.PI*i/visible.length;pos.set(n.site,{x:330+265*Math.cos(a),y:330+265*Math.sin(a)});});
  const svg=s('svg',{viewBox:'0 0 660 660',role:'img','aria-label':'Annunci Neighbor della rete '+current.key});
  const defs=s('defs'),marker=s('marker',{id:'arrow',viewBox:'0 0 10 10',refX:'9',refY:'5',markerWidth:'6',markerHeight:'6',orient:'auto-start-reverse'});marker.append(s('path',{d:'M0 0 L10 5 L0 10z',fill:'#a9bdcb'}));defs.append(marker);svg.append(defs);
  current.edges.forEach(e=>{
    if(!pos.has(e.source)||!pos.has(e.destination)||e.source===e.destination)return;
    if(value!=='all'&&e.source!==Number(value)&&e.destination!==Number(value))return;
    const p=pos.get(e.source),q=pos.get(e.destination),dx=q.x-p.x,dy=q.y-p.y,len=Math.hypot(dx,dy),ux=dx/len,uy=dy/len;
    const x1=p.x+ux*29,y1=p.y+uy*29,x2=q.x-ux*35,y2=q.y-uy*35,cx=(x1+x2)/2-uy*20,cy=(y1+y2)/2+ux*20;
    const active=value!=='all'&&e.source===Number(value);
    const path=s('path',{d:'M'+x1+' '+y1+' Q'+cx+' '+cy+' '+x2+' '+y2,fill:'none',stroke:active?'#ffbb70':'#8fa6b6','stroke-opacity':value==='all'?'.30':'.90','stroke-width':active?'2.5':'1.4','marker-end':'url(#arrow)'});
    const title=s('title');title.textContent=siteName(e.source)+' annuncia '+siteName(e.destination)+' · '+count(e.count)+' osservazioni';path.append(title);svg.append(path);
  });
  visible.forEach(n=>{
    const p=pos.get(n.site),color=n.tag==='R'?'#ffbb70':n.tag==='P'?'#8cc9df':'#aebfc9';
    const group=s('g',{class:'node',tabindex:'0',role:'button','aria-label':siteName(n)+' '+n.freq_mhz+' MHz'});
    group.append(s('circle',{cx:p.x,cy:p.y,r:29,fill:'#19252f',stroke:color,'stroke-width':Number(value)===n.site?4:2}));
    const label=s('text',{x:p.x,y:p.y+2,fill:'#e9f1f5','text-anchor':'middle','font-size':17,'font-weight':700});label.textContent=isTetra()?(n.la??'?'):n.site;
    if(isTetra())label.setAttribute('font-size','12');
    const title=s('title');title.textContent=siteName(n)+' · '+n.freq_mhz+' MHz · CC '+(n.cc??'?');group.append(title);
    const state=s('text',{x:p.x,y:p.y+17,fill:color,'text-anchor':'middle','font-size':10});state.textContent='['+n.tag+']';group.append(label,state);
    group.onclick=()=>chooseSite(n.site);group.onkeydown=e=>{if(e.key==='Enter')chooseSite(n.site);};svg.append(group);
  });
  $('graph').replaceChildren(svg);
  if(visible.length<current.nodes.length)$('graph').append(node('p','Vista grafica limitata a 60 nodi. Tabelle ed export includono tutta la rete.',{className:'form-note'}));
}
let identifierPage=0;
const identifierPageSize=50;
const kindNames={radio:'Radio ID',talkgroup:'TG',destination:'Destinazione incerta'};
const attributionNames={decoded_identity:'Identità ricevuta',received_frequency:'Frequenza controllo ricevuta',channel_frequency_correlation:'Correlazione con canale annunciato',user:'Associazione manuale',user_network_only:'Rete manuale, sito ignoto',unassigned:'Non attribuito'};
function configureIdentifiers(){
  const c=current.census||{all:[],by_site:{},warnings:[]};
  const sites=new Set([...Object.keys(c.by_site),...current.nodes.map(n=>String(n.site))]);
  $('identifier-site').replaceChildren(node('option','ALL · Tutti i siti',{value:'all'}),...Array.from(sites).sort((a,b)=>a==='unknown'?1:b==='unknown'?-1:Number(a)-Number(b)).map(s=>node('option',s==='unknown'?'Sito non attribuito':siteName(s),{value:s})));
  kindNames.radio=isTetra()?'ISSI':'Radio ID';kindNames.talkgroup=isTetra()?'GSSI':'TG';
  $('identifier-search').value='';$('identifier-kind').value='all';identifierPage=0;
  $('identifier-detail').replaceChildren();
  $('identifier-warnings').replaceChildren(...c.warnings.map(w=>node('p',w,{className:'form-note'})));
}
function identifierView(){
  const c=current.census||{all:[],by_site:{}};
  const site=$('identifier-site').value;
  return site==='all'?c.all:(c.by_site[site]||[]);
}
function filteredIdentifiers(){
  const query=$('identifier-search').value.trim().toLowerCase(),kind=$('identifier-kind').value;
  const rows=identifierView().filter(r=>(kind==='all'||r.kind===kind||(kind==='all_call'&&r.classification.startsWith('all_call')))&&(!query||[r.id,r.hex,r.label].some(v=>String(v).toLowerCase().includes(query))));
  const sort=$('identifier-sort').value;
  return rows.sort((a,b)=>sort==='observations'?(b.observations-a.observations||a.id-b.id):sort==='last_seen'?String(b.last_seen||'').localeCompare(a.last_seen||''):(a.id-b.id||a.kind.localeCompare(b.kind)));
}
function identifierSites(r){return r.sites.map(s=>s===null?'?':isTetra()?siteName(s):s).join(', ')||'—';}
function showIdentifier(r){
  const box=$('identifier-detail');box.replaceChildren(node('h3',(kindNames[r.kind]||r.kind)+' '+r.id+' · '+r.hex));
  box.append(node('p',(r.label||'Nessuna etichetta')+' · classificazione: '+r.classification_source),node('p','Attribuzione: '+r.attribution.map(s=>attributionNames[s]||s).join('; ')),node('p','Fonti: '+Object.entries(r.sources).map(([k,v])=>k+': '+count(v)).join('; ')));
  if(r.evidence_level)box.append(node('p','Evidenza: '+r.evidence_level+'. '+(r.export_default?'Proposto per l’export secondo il tipo di indirizzo.':'Escluso dall’export predefinito; resta nel censimento.'),{className:'form-note'}));
  r.evidence.forEach(e=>{box.append(node('p',e.file+' · '+(e.site===null?'?':siteName(e.site))+' · riga '+e.line+' · '+(e.timestamp||'orario assente')+' · '+e.integrity,{className:'form-note'}));if(e.correlation?.payload)box.append(node('p','Payload correlato: '+e.correlation.payload.file+' · riga '+e.correlation.payload.line+' · '+e.correlation.payload.timestamp,{className:'form-note'}));if(e.network_support)box.append(node('p','Annuncio RAS della rete: '+e.network_support.file+' · riga '+e.network_support.line,{className:'form-note'}));});
}
function renderIdentifiers(){
  const view=identifierView(),rows=filteredIdentifiers(),pages=Math.max(1,Math.ceil(rows.length/identifierPageSize));
  identifierPage=Math.min(identifierPage,pages-1);
  $('identifier-summary').textContent=count(view.filter(r=>r.kind==='radio').length)+(isTetra()?' ISSI · ':' radio ID · ')+count(view.filter(r=>r.kind==='talkgroup').length)+(isTetra()?' GSSI (incluse ':' TG (incluse ')+count(view.filter(r=>r.classification.startsWith('all_call')).length)+' All Call) · '+count(view.filter(r=>r.kind==='destination').length)+' destinazioni incerte. Risultati del filtro: '+count(rows.length)+'.';
  const visible=rows.slice(identifierPage*identifierPageSize,(identifierPage+1)*identifierPageSize);
  limitRecords($('identifier-table'),visible.length);
  if(!visible.length)$('identifier-table').replaceChildren(node('p','Nessun identificativo per questa selezione.'));
  else {
    const t=table(['Tipo','ID','Hex','Etichetta / All Call','Siti','Osservazioni','Eventi/file','Prima osservazione','Ultima osservazione','Corrispondenti'],visible.map(r=>[kindNames[r.kind]||r.kind,r.id,r.hex,r.label||'—',identifierSites(r),count(r.observations),count(r.event_records),r.first_seen||'—',r.last_seen||'—',r.peers.slice(0,8).map(p=>(p.kind==='radio'?'ID ':p.kind==='talkgroup'?'TG ':'? ')+p.id).join(', ')+(r.peers.length>8?' +'+(r.peers.length-8):'')]));
    t.querySelectorAll('tbody tr').forEach((row,i)=>{row.tabIndex=0;row.className='identifier-row';row.onclick=()=>showIdentifier(visible[i]);row.onkeydown=e=>{if(e.key==='Enter')showIdentifier(visible[i]);};});
    $('identifier-table').replaceChildren(t);
  }
  $('identifier-page').textContent='Pagina '+(identifierPage+1)+' / '+pages;
  $('identifier-prev').disabled=identifierPage===0;$('identifier-next').disabled=identifierPage+1>=pages;
  updateRecordLimits();
}
for(const id of ['identifier-site','identifier-kind','identifier-sort'])$(id).onchange=()=>{identifierPage=0;$('identifier-detail').replaceChildren();renderIdentifiers();};
$('identifier-search').oninput=()=>{identifierPage=0;$('identifier-detail').replaceChildren();renderIdentifiers();};
$('identifier-prev').onclick=()=>{identifierPage--;renderIdentifiers();};$('identifier-next').onclick=()=>{identifierPage++;renderIdentifiers();};
$('identifier-csv').onclick=()=>{
  const quote=v=>'"'+String(v??'').replace(/^[\s]*[=+@-]/,m=>"'"+m).replaceAll('"','""')+'"';
  const headers=['Rete','Vista','Tipo','ID','Hex','Etichetta','Classificazione','Origine_classificazione','Siti','Osservazioni','Eventi_distinti_per_file','Prima','Ultima','Fonti','Attribuzione'];
  const rows=filteredIdentifiers().map(r=>[current.key,$('identifier-site').value,r.kind,r.id,r.hex,r.label,r.classification,r.classification_source,identifierSites(r),r.observations,r.event_records,r.first_seen,r.last_seen,JSON.stringify(r.sources),r.attribution.join(', ')]);
  download('DMRAnalyzer_Identificativi_vista.csv',['\ufeff'+[headers,...rows].map(row=>row.map(quote).join(';')).join('\r\n')+'\r\n'],'text/csv;charset=utf-8');
};
function download(name,parts,type){const blob=new Blob(parts,{type}),url=URL.createObjectURL(blob),link=node('a',undefined,{href:url,download:name});document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);}
function reportHTML(){rememberCodeplug();if(globalThis.rememberTetra)globalThis.rememberTetra();return '<!doctype html>\n'+document.documentElement.outerHTML;}
const zipTable=Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=c&1?0xEDB88320^(c>>>1):c>>>1;return c>>>0;});
function crc32(bytes){let c=0xFFFFFFFF;for(const b of bytes)c=zipTable[(c^b)&255]^(c>>>8);return (c^0xFFFFFFFF)>>>0;}
function zip(entries){
  const enc=new TextEncoder(),locals=[],centrals=[];let offset=0,centralSize=0;
  for(const [name,text] of Object.entries(entries)){
    const filename=enc.encode(name),data=text instanceof Uint8Array?text:enc.encode(text),crc=crc32(data),local=new Uint8Array(30+filename.length),v=new DataView(local.buffer);
    v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x0800,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);v.setUint16(26,filename.length,true);local.set(filename,30);
    const central=new Uint8Array(46+filename.length),c=new DataView(central.buffer);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x0800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,data.length,true);c.setUint32(24,data.length,true);c.setUint16(28,filename.length,true);c.setUint32(42,offset,true);central.set(filename,46);
    locals.push(local,data);centrals.push(central);offset+=local.length+data.length;centralSize+=central.length;
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,centrals.length,true);e.setUint16(10,centrals.length,true);e.setUint32(12,centralSize,true);e.setUint32(16,offset,true);
  return [...locals,...centrals,end];
}
document.querySelectorAll('[data-download]').forEach(button=>button.onclick=()=>{const name=button.dataset.download;download('DMRAnalyzer_'+name,[(name.endsWith('.csv')?'\ufeff':'')+FILES[name]],name.endsWith('.json')?'application/json':'text/plain;charset=utf-8');});
$('save-html').onclick=()=>download('DMRAnalyzer_Report.html',[reportHTML()],'text/html;charset=utf-8');
$('save-zip').onclick=()=>{const entries={'DMRAnalyzer_Report.html':reportHTML()};Object.entries(FILES).forEach(([name,text])=>entries[name]=(name.endsWith('.csv')?'\ufeff':'')+text);download('DMRAnalyzer_Rapporto.zip',zip(entries),'application/zip');};
$('network').replaceChildren(...D.networks.map(n=>node('option',identityLabel(n)+' · '+n.brand,{value:n.key})));
$('network').onchange=selectNetwork;$('focus').onchange=()=>chooseSite($('focus').value);$('filter').onchange=renderTable;
document.querySelectorAll('[data-tetra-download]').forEach(b=>b.hidden=!FILES[b.dataset.download]);
const groups=[
  [D.networks.filter(n=>n.protocol==='TETRA').length,'reti TETRA'],
  [D.networks.filter(n=>['TINY','SMALL','LARGE','HUGE'].includes(n.model)&&!n.inventory_only).length,'reti Tier III'],
  [D.networks.filter(n=>['CAPACITY_PLUS','CONNECT_PLUS'].includes(n.model)&&!n.inventory_only).length,'reti trunk MOTOTRBO'],
  [D.networks.filter(n=>n.protocol==='TIER_II').length,'portanti locali candidate'],
  [D.networks.filter(n=>n.inventory_only).length,'inventari senza topologia']
].filter(([n])=>n).map(([n,label])=>n+' '+label).join(' · ');
$('input-name').textContent=D.input_name+' · '+count(D.summary.messages)+' messaggi · '+count(D.files.reduce((a,f)=>a+(f.event_rows||0),0))+' righe eventi · '+groups;
$('full-report').textContent=FILES['Rete.txt'];$('hash').textContent='SHA256 input: '+D.input_sha256;$('version').textContent='DMRAnalyzer '+D.version;
limitRecords($('full-report'),FILES['Rete.txt'].split('\n').length);
$('captures').replaceChildren(...D.files.map(f=>{const row=node('tr');[f.name,count(f.messages),count(f.failed),count(f.sync_loss),(f.first||'—')+' — '+(f.last||'—')].forEach(v=>cell(row,v));return row;}));
updateRecordLimits();
const badGrants=D.grant_crc_checks.filter(g=>g.crc==='bad').reduce((n,g)=>n+g.count,0),protectedCount=D.protected_or_vendor_grants.reduce((n,g)=>n+g.count,0);
if(D.summary.tetra_networks)$('integrity').append(node('p','TETRA: '+count(D.summary.tetra_neighbor_observations)+' voci Neighbor da messaggi PASSED del logger. Nessun CRC TETRA ricalcolato: i blocchi originali non sono presenti. Gli indirizzi MAC cifrati non sono censiti come utenti.'));
$('integrity').append(node('p',count(D.summary.neighbor_crc_valid)+' annunci Neighbor con CRC ricalcolato valido e identità sorgente coerente.'),node('p',count(badGrants)+' righe etichettate come grant con MSG completo falliscono il CRC. '+count(protectedCount)+' blocchi grant protetti o vendor restano non interpretati.'),node('p','Il CRC a 16 bit non esclude ogni falso positivo: vengono richieste ripetizione e identità sorgente coerente. Le evidenze JSON conservano file, riga e messaggio esadecimale.'));
$('integrity').append(node('p',count((D.motorola_unverified||[]).reduce((a,e)=>a+e.count,0))+' messaggi Motorola senza MSG grezzo: conservati come diagnostica, senza trasformarli in Neighbor o canali verificati. Le identità SLC usano un CRC8 distinto dal CRC16 CSBK.'));
const compressedIgnored=(D.identifier_diagnostics||[]).reduce((n,f)=>n+(f.ignored.compressed_destination||0),0);
$('integrity').append(node('p',compressedIgnored+' destinazioni visualizzate (c) escluse come ID grezzi. I TG acquisiti dai campi a 24 bit con CRC valido restano utilizzabili. ID individuali, TG e destinazioni incerte restano distinti; una All Call locale non viene trasformata in 16777215.'));
if(location.protocol==='file:')$('new-analysis').hidden=true;
selectNetwork();

const CP=JSON.parse(FILES['Network_Profile.json']);
let savedInitial={};try{savedInitial=JSON.parse($('codeplug-state')?.textContent||'{}');}catch{}
const manualChannels={},manualPlans=savedInitial.__plans&&typeof savedInitial.__plans==='object'?savedInitial.__plans:{};
for(const p of CP.networks){const rows=savedInitial.__manualRows?.[p.key];manualChannels[p.key]=Array.isArray(rows)?rows.slice(0,128).filter(r=>r&&/^manual:[0-9]+$/.test(r.id)&&p.sites.some(s=>s.site===r.site)):[];}

let codeplugBase=null,baseLoading=false,baseGeneration=0;
function configureCodeplug(){
  $('codeplug-networks').replaceChildren(...CP.networks.map((p,i)=>{
    let state={};try{state=JSON.parse($('codeplug-state').textContent||'{}');}catch{}
    const support=DMRCodeplug.targetSupport(p,{motorolaMode:state['cp-motorola-'+i]||'fallback'});
    const box=node('fieldset',undefined,{className:'cp-network'}),legend=node('legend');
    const select=node('input',undefined,{id:'cp-net-'+i,type:'checkbox',className:'cp-net',checked:i===0});select.dataset.index=i;
    const label=node('label',undefined,{className:'check'});label.append(select,node('b',p.key+' · '+p.brand));legend.append(label);box.append(legend);
    const networkLabel=node('label','Nome rete: '),networkName=node('input',undefined,{id:'cp-name-'+i,type:'text',value:DMRCodeplug.detectedName(p),maxLength:64,className:'cp-name'});
    networkName.setAttribute('aria-label','Nome rete '+p.key);networkLabel.append(networkName);box.append(networkLabel,node('p','Identità rilevata: '+DMRCodeplug.detectedName(p)+'. Il nome è modificabile; MODEL/NET restano quelli acquisiti. RadioFoundry conserva fino a 16 byte UTF-8.',{className:'form-note'}));
    if(p.protocol==='CAPACITY_PLUS'){
      const target=node('select',undefined,{id:'cp-motorola-'+i});[['fallback','RadioFoundry standard · canali fissi'],['experimental','Capacity Plus nativo · DM32-nxdn-p25 (sperimentale)']].forEach(([value,text])=>target.append(node('option',text,{value})));
      target.value=state['cp-motorola-'+i]||'fallback';
      const tl=node('label','Esportazione Motorola: ');tl.append(target);box.append(tl,node('p','Il target nativo segue il rest channel su un solo sito con LCN fisici 1–8 e CC per ripetitore. Seleziona un solo sito e marca almeno un seme di controllo. Richiede firmware/editor compatibili con capPlus; Capsule+ main verificato non include questa funzione. MODEL/NET del contenitore T3 sono segnaposto inattivi.',{className:'form-note'}));
      target.onchange=()=>{rememberCodeplug();configureCodeplug();restoreCodeplug();updateCodeplugTarget();$('cp-status').replaceChildren();};
    }
    if(support.trunk)box.append(node('p','Rete trunk '+support.protocol+' · numerazione '+support.numbering+(support.nativeNumbering?' · origine '+support.nativeNumbering:'')+' · '+(support.mode==='capacity_plus'?'sistema Capacity Plus sperimentale':support.nativeTrunk?'sistema nativo RadioFoundry':'profilo trunk completo; RadioFoundry: ripiego su canali fissi'),{className:'form-note cp-trunk-support'}));
    if(!support.supported||support.mode==='conventional')box.append(node('p',support.reason,{className:'form-note cp-support-note'}));
    if(p.protocol==='TETRA'){select.addEventListener('change',()=>{$('cp-status').replaceChildren();updateCodeplugTarget();});box.append(node('p','Per il codeplug TETRA usa il pannello M17Forge qui sotto: memorie native BIN e fusione con una base caricata. Il target RadioFoundry DMR resta separato.',{className:'notice'}));return box;}
    const choices=node('div',undefined,{className:'scroll cp-channel-list'}),rows=[];
    const validCC=cc=>Number.isInteger(cc)&&cc>=0&&cc<=15;
    const channelRows=DMRCodeplug.channelRows(p,manualChannels[p.key]);
    p.sites.forEach(s=>{
      const inherit=[],trafficChecks=[];
      let master,masterSource;
      const refresh=()=>{
        masterSource.textContent=master.value!==''&&Number(master.value)!==s.cc?'Manuale':validCC(s.cc)?'Rilevato':'Non rilevato';
        inherit.forEach(({input,hint})=>{
          const value=master.value!==''?master.value:validCC(s.cc)?s.cc:'?';
          input.placeholder='Master '+value;hint.textContent=input.value!==''?'Manuale':'Eredita master ('+value+')';
        });
      };
      channelRows.filter(r=>r.site===s.site).forEach((r,j)=>{
        const suffix=i+'-'+s.site+'-'+(r.channel??'unknown')+'-'+(r.rxHz??'unknown')+(r.id.startsWith('manual:')?'-'+r.id.replace(':','-'):'');
        const check=node('input',undefined,{id:r.control?'cp-select-'+i+'-'+s.site:'cp-row-'+suffix,type:'checkbox',className:r.control?'cp-site cp-row-select':'cp-row-select',checked:r.id.startsWith('manual:')?false:r.control?(s.control_received??s.received):s.control_received!==undefined?r.tag==='R':s.received});
        Object.assign(check.dataset,{site:s.site,rowId:r.id});
        const siteLabel=node('label',undefined,{className:'check'});siteLabel.append(check,node('span',p.protocol==='TIER_II'?'Portante locale':'Site '+s.site));
        const lcn=node('input',undefined,{id:'cp-channel-'+i+'-'+s.site+'-'+j,type:'number',min:1,max:4094,step:1,className:'cp-channel',value:r.channel??'',placeholder:support.trunk?support.numbering+' ?':'Facoltativo'});
        lcn.setAttribute('aria-label','LCN '+p.key+' Site '+s.site+' '+(r.control?'master':'traffico '+j));
        const rx=node('input',undefined,{id:'cp-rx-'+i+'-'+s.site+'-'+j,type:'number',min:0,step:'0.00001',className:'cp-rx',value:r.rxHz?r.rxHz/1e6:'',placeholder:'RX non determinata'});
        rx.setAttribute('aria-label','RX MHz '+p.key+' Site '+s.site+' '+(r.control?'master':'traffico '+j));
        const tx=node('input',undefined,{id:'cp-tx-'+i+'-'+s.site+'-'+j,type:'number',min:'0.00001',step:'0.00001',className:'cp-tx',value:r.rxHz?r.rxHz/1e6:'',placeholder:'TX obbligatoria'});
        tx.setAttribute('aria-label','TX MHz '+p.key+' Site '+s.site+' riga '+j);tx.dataset.rowId=r.id;
        let previousRX=rx.value;
        rx.addEventListener('input',()=>{if(tx.value===previousRX||tx.value==='')tx.value=rx.value;previousRX=rx.value;});
        const txField=node('div');txField.append(tx,node('small','TX=RX: segnaposto RX-only se uplink non noto.',{className:'cp-evidence'}));
        const role=node('select',undefined,{id:'cp-role-'+i+'-'+s.site+'-'+j,className:'cp-role'});role.dataset.rowId=r.id;
        [['control',support.protocol==='CAPACITY_PLUS'?'Rest / riferimento':'Controllo'],['traffic','Traffico']].forEach(([value,text])=>role.append(node('option',text,{value})));role.value=r.control?'control':'traffic';
        role.setAttribute('aria-label','Ruolo LCN '+p.key+' Site '+s.site+' riga '+j);
        const roleField=node('div');roleField.append(role,node('small','Rilevato: '+(r.control?support.referenceLabel:'Traffico'),{className:'cp-evidence'}));
        if(r.native_channels?.length)roleField.append(node('small','Origine: '+r.native_channels.map(n=>'LSN '+n.lsn+' / TS'+n.timeslot+' / '+n.role).join('; '),{className:'cp-evidence'}));
        const lcnField=node('div'),rxField=node('div');lcnField.append(lcn);rxField.append(rx);
        const evidence=node('small',undefined,{className:'cp-evidence'}),rxEvidence=node('small',undefined,{className:'cp-evidence'});
        const refreshEvidence=()=>{
          evidence.textContent='Acquisito: '+(r.channel??'?')+(r.channel_status==='candidate'?'*':'')+(r.evidence?.integrity?' · '+r.evidence.integrity:'')+(lcn.value!==''&&Number(lcn.value)!==r.channel?' · Manuale':'');
          rxEvidence.textContent='Acquisita: '+(r.rxHz?(r.rxHz/1e6).toFixed(5):'?')+' ['+(r.tag||'U')+']'+(rx.value!==''&&Number(rx.value)*1e6!==r.rxHz?' · Manuale':'');
        };
        lcn.addEventListener('input',refreshEvidence);rx.addEventListener('input',refreshEvidence);refreshEvidence();lcnField.append(evidence);rxField.append(rxEvidence);
        const input=node('input',undefined,{id:r.control?'cp-master-'+i+'-'+s.site:'cp-lcn-'+suffix,type:'number',min:0,max:15,step:1,className:r.control?'cp-master-cc':'cp-lcn-cc',value:validCC(r.cc)?String(r.cc):''});
        Object.assign(input.dataset,{site:s.site,channel:r.channel??'',rxHz:r.rxHz??'',original:validCC(r.cc)?r.cc:''});
        input.setAttribute('aria-label','Color Code '+p.key+' Site '+s.site+' '+(r.control?'master':'LCN '+(r.channel??'?')));
        const hint=node('span',validCC(r.cc)?'Rilevato':'Non rilevato',{className:'form-note cp-cc-source'});
        if(r.control){
          master=input;masterSource=hint;master.addEventListener('input',refresh);
          check.addEventListener('change',()=>trafficChecks.forEach(c=>{c.checked=check.checked;}));
        }else{
          trafficChecks.push(check);
          if(validCC(r.cc))input.addEventListener('input',()=>{hint.textContent=input.value!==''&&Number(input.value)!==r.cc?'Manuale':'Rilevato LCN';});
          else{inherit.push({input,hint});input.addEventListener('input',refresh);}
        }
        const cells=[siteLabel,support.trunk?roleField:(r.control?support.referenceLabel:'Traffico'),lcnField,rxField,txField,input,hint];
        // Stable row identity survives edits of both LCN and frequency.
        lcn.dataset.rowId=r.id;rx.dataset.rowId=r.id;input.dataset.rowId=r.id;
        if(support.mode==='conventional'){
          const slot=node('select',undefined,{id:'cp-slots-'+i+'-'+s.site+'-'+j,className:'cp-slots'});slot.dataset.rowId=r.id;
          [['both','TS1 + TS2'],['1','TS1'],['2','TS2']].forEach(([value,text])=>slot.append(node('option',text,{value})));
          slot.setAttribute('aria-label','Slot RX '+p.key+' Site '+s.site+' riga '+j);cells.push(slot);
        }
        rows.push(cells);
      });
      refresh();
    });
    if(rows.length)choices.append(table(['Sito / Usa','Tipo',support.trunk?support.numbering:'LCN','RX MHz','TX MHz','Color Code','Origine CC',...(support.mode==='conventional'?['Slot RX']:[])],rows));
    else choices.append(node('p','Nessun canale di sito disponibile.',{className:'form-note'}));
    box.append(choices);
    const addControls=node('div',undefined,{className:'controls'}),addSite=node('select',undefined,{id:'cp-add-site-'+i});
    p.sites.forEach(s=>addSite.append(node('option',p.protocol==='TIER_II'?'Portante locale':'Site '+s.site,{value:String(s.site)})));
    const addRow=node('button','Aggiungi canale',{id:'cp-add-row-'+i});
    addRow.onclick=()=>{
      if(manualChannels[p.key].length>=128){$('cp-status').textContent='Massimo 128 righe manuali per rete.';return;}
      rememberCodeplug();const number=1+Math.max(0,...manualChannels[p.key].map(r=>Number(r.id.split(':')[1])));
      manualChannels[p.key].push({id:'manual:'+number,site:Number(addSite.value),channel:null,rxHz:null});
      rememberCodeplug();configureCodeplug();restoreCodeplug();updateCodeplugTarget();
    };
    addControls.append(addSite,addRow);box.append(addControls);
    if(support.tier3){
      const planBox=node('div',undefined,{className:'controls'}),plan=p.frequency_plan;
      const first=node('input',undefined,{id:'cp-plan-first-'+i,type:'number',min:1,max:4094,value:plan?.first_lcn??1});first.setAttribute('aria-label','Primo LCN piano '+p.key);
      const base=node('input',undefined,{id:'cp-plan-base-'+i,type:'number',step:'0.00001',placeholder:'RX primo LCN MHz',value:plan?.base_hz?plan.base_hz/1e6:''});base.setAttribute('aria-label','RX base piano MHz '+p.key);
      const step=node('select',undefined,{id:'cp-plan-step-'+i});[5,6.25,10,12.5,15,20,25,30].forEach(n=>step.append(node('option',n+' kHz',{value:String(n)})));step.value=String((plan?.step_hz??12500)/1000);
      const apply=node('button','Calcola RX mancanti',{id:'cp-plan-apply-'+i});
      apply.onclick=()=>{
        const firstLCN=Number(first.value),baseHz=Math.round(Number(base.value)*1e6),stepHz=Number(step.value)*1000;
        if(!Number.isInteger(firstLCN)||firstLCN<1||firstLCN>4094||!Number.isInteger(baseHz)||baseHz<=0||baseHz>=1e9||baseHz%10){$('cp-status').textContent='Completa il piano: primo LCN e RX base valida sulla griglia 10 Hz.';return;}
        let count=0;
        box.querySelectorAll('tbody tr').forEach(tr=>{const lcn=tr.querySelector('.cp-channel'),rx=tr.querySelector('.cp-rx');if(!lcn||!rx||rx.value!==''||lcn.value==='')return;const hz=baseHz+(Number(lcn.value)-firstLCN)*stepHz;if(hz>0&&hz<1e9&&hz%10===0){rx.value=(hz/1e6).toFixed(5);rx.dispatchEvent(new Event('input',{bubbles:true}));count++;}});
        manualPlans[p.key]={first_lcn:firstLCN,base_hz:baseHz,step_hz:stepHz,origin:'manual_interpolation',filled_rows:count};
        $('cp-status').textContent=count+' RX mancanti calcolate. Controlla e seleziona le righe; abilita i dati provvisori per esportarle.';
      };
      planBox.append(node('span','Piano RX:'),first,base,step,apply);box.append(planBox);
      box.append(node('p','Il calcolo riempie solo RX mancanti e aggiorna TX=RX se non compilata. Non sovrascrive le frequenze esposte: puoi correggerle singolarmente. Le interpolazioni richiedono revisione.',{className:'form-note'}));
      const layoutLabel=node('label','Adattamento ai limiti: '),layout=node('select',undefined,{id:'cp-strategy-'+i});
      [['explicit','Tabella compatibile firmware corrente (8 voci)'],['full','Tutti gli LCN in un unico sistema (formato editor)'],['auto','Automatico: piano, poi profili manuali'],['plan','Sistema unico con piano verificato'],['split','Profili espliciti con passaggio manuale']].forEach(([value,text])=>layout.append(node('option',text,{value})));
      layout.value='full';layoutLabel.append(layout);box.append(layoutLabel);
      const policyLabel=node('label','Siti ammessi: '),policy=node('select',undefined,{id:'cp-sites-policy-'+i});
      [['selected','Solo siti selezionati'],['any','Qualsiasi sito della stessa MODEL/NET']].forEach(([value,text])=>policy.append(node('option',text,{value})));
      policyLabel.append(policy);box.append(policyLabel,node('p','Il piano richiede dati provvisori accettati e mantiene controlli ed eccezioni espliciti. Whitelist aperta significa qualsiasi sito della stessa rete. I profili condividono la zona e le TGL, ma il passaggio è manuale: nessun roaming automatico tra profili.',{className:'form-note'}));
      const calls=node('div',undefined,{className:'controls'});
      for(const [key,text] of [['allCalls','Segui le chiamate a tutti'],['emergencyAny','Segui le emergenze su ogni gruppo'],['privateCalls','Ricevi chiamate private']]){
        const label=node('label',text,{className:'check'});label.prepend(node('input',undefined,{id:'cp-call-'+key+'-'+i,type:'checkbox',checked:true}));calls.append(label);
      }
      box.append(calls,node('p','Segui tutti i gruppi usa la casella generale sopra. Queste opzioni regolano la ricezione: non inventano contatti o TG rilevati.',{className:'form-note'}));
      const noLearn=node('label','Non imparare i canali dal controllo (richiede piano fisso valido)',{className:'check'});noLearn.prepend(node('input',undefined,{id:'cp-plan-no-learn-'+i,type:'checkbox'}));box.append(noLearn);
      const controls=node('div',undefined,{className:'controls'});
      const par=node('select',undefined,{id:'cp-par-'+i});[['auto','PAR acquisito'],['0','00 · Nessuna categoria'],['1','01 · Categoria A'],['2','10 · Categoria B'],['3','11 · A e B']].forEach(([value,text])=>par.append(node('option',text,{value})));
      const pl=node('label','PAR rete: ');pl.append(par);controls.append(pl);
      const category=node('select',undefined,{id:'cp-category-'+i});[['auto','Categoria da PAR'],['a','Categoria A'],['b','Categoria B']].forEach(([value,text])=>category.append(node('option',text,{value})));
      const cl=node('label','Categoria radio: ');cl.append(category);controls.append(cl);box.append(controls);
    }
    box.append(node('p','LCN, RX, TX e CC modificabili anche quando non determinati. Ogni riga è selezionabile; la casella della portante di riferimento seleziona/deseleziona anche il traffico del sito. CC da 0 a 15; senza CC proprio un LCN eredita il riferimento del sito. '+(support.tier3?'Controllo equivale alla spunta RadioFoundry; traffico alla casella vuota. Il formato salva più di 8 LCN per sistema (256 voci complessive nel codeplug). Il firmware corrente carica le prime 8 mappature esplicite e 4 controlli; il piano può coprire altri LCN. PAR è una maschera di rete: la radio usa A oppure B. ':support.mode==='conventional'?'LCN facoltativo per i canali convenzionali. TS1 + TS2 genera due canali sulla stessa portante. Un TG viene associato come contatto; più TG formano una lista RX della rete. ':'')+'Le modifiche manuali non alterano le evidenze acquisite.',{className:'form-note'}));
    select.addEventListener('change',()=>{$('cp-status').replaceChildren();updateCodeplugTarget();});return box;
  }));
  limitRecords($('codeplug-networks'),CP.networks.length);updateRecordLimits();
}
function codeplugSelection(){
  return Array.from(document.querySelectorAll('.cp-net:checked')).map(check=>{
    const i=Number(check.dataset.index),box=check.closest('fieldset');
    const sites=[...new Set(Array.from(box.querySelectorAll('.cp-row-select:checked')).map(c=>Number(c.dataset.site)))];
    const edited=selector=>Array.from(box.querySelectorAll(selector)).filter(c=>sites.includes(Number(c.dataset.site))&&c.value!==''&&(c.dataset.original===''||Number(c.value)!==Number(c.dataset.original)));
    const channelEdits=Array.from(box.querySelectorAll('.cp-row-select')).filter(c=>sites.includes(Number(c.dataset.site))).map(c=>{
      const fields=Array.from(box.querySelectorAll('[data-row-id]')).filter(f=>f.dataset.rowId===c.dataset.rowId);
      const slot=fields.find(f=>f.classList.contains('cp-slots'));
      const tx=fields.find(f=>f.classList.contains('cp-tx')),role=fields.find(f=>f.classList.contains('cp-role'));
      const lcn=fields.find(f=>f.classList.contains('cp-channel')),rx=fields.find(f=>f.classList.contains('cp-rx')),cc=fields.find(f=>f.classList.contains('cp-master-cc')||f.classList.contains('cp-lcn-cc'));
      return {id:c.dataset.rowId,enabled:c.checked,...(slot?{slots:slot.value==='both'?[1,2]:[Number(slot.value)]}:{}),...(role?{control:role.value==='control'}:{}),txHz:tx.value===''?null:Math.round(Number(tx.value)*1e6),channel:lcn.value===''?null:Number(lcn.value),rxHz:rx.value===''?null:Number((Number(rx.value)*1e6).toFixed(6)),
        ...(cc.value!==''&&(cc.dataset.original===''||Number(cc.value)!==Number(cc.dataset.original))?{colorCode:Number(cc.value)}:{})};
    });
    return {key:CP.networks[i].key,...($('cp-motorola-'+i)?{motorolaMode:$('cp-motorola-'+i).value}:{}),name:$('cp-name-'+i).value,manualRows:manualChannels[CP.networks[i].key],interpolation:manualPlans[CP.networks[i].key]||null,sites,...($('cp-category-'+i)?{calls:{allCalls:$('cp-call-allCalls-'+i).checked,emergencyAny:$('cp-call-emergencyAny-'+i).checked,privateCalls:$('cp-call-privateCalls-'+i).checked,followAll:$('cp-monitor').checked},planNoLearn:$('cp-plan-no-learn-'+i).checked,systemStrategy:$('cp-strategy-'+i).value,sitePolicy:$('cp-sites-policy-'+i).value,category:$('cp-category-'+i).value,par:$('cp-par-'+i).value==='auto'?null:Number($('cp-par-'+i).value)}:{}),channelEdits,
      siteColorCodes:edited('.cp-master-cc').filter(c=>channelEdits.some(r=>r.id===c.dataset.rowId&&r.enabled)).map(c=>({site:Number(c.dataset.site),colorCode:Number(c.value)})),
      channelColorCodes:edited('.cp-lcn-cc').filter(c=>c.dataset.channel!==''&&c.dataset.rxHz!==''&&channelEdits.some(r=>r.id===c.dataset.rowId&&r.enabled)).map(c=>({site:Number(c.dataset.site),channel:Number(c.dataset.channel),rxHz:Number(c.dataset.rxHz),colorCode:Number(c.value)}))};
  });
}
function codeplugOptions(){return {allowProvisional:$('cp-provisional').checked,privateContacts:$('cp-contacts').checked,weakIdentifiers:$('cp-weak-identifiers').checked,monitor:$('cp-monitor').checked};}
function updateCodeplugTarget(){
  const selected=Array.from(document.querySelectorAll('.cp-net:checked')).map(c=>CP.networks[Number(c.dataset.index)]);
  const selectedSupport=p=>DMRCodeplug.targetSupport(p,{motorolaMode:$('cp-motorola-'+CP.networks.indexOf(p))?.value});
  const unsupported=selected.filter(p=>!selectedSupport(p).supported),button=$('cp-yaml');
  button.disabled=!selected.length||unsupported.length>0;
  button.classList.toggle('cp-unavailable',button.disabled);
  button.textContent=unsupported.length?'Export RadioFoundry non disponibile':selected.some(p=>selectedSupport(p).mode==='capacity_plus')?'Codeplug Capacity Plus YAML · sperimentale':'Codeplug RadioFoundry YAML';
  const help=!selected.length?'Seleziona almeno una rete.':unsupported.length?unsupported.map(p=>p.key+': '+selectedSupport(p).reason).join(' '):selected.map(p=>selectedSupport(p).mode==='conventional'||selectedSupport(p).mode==='capacity_plus'?p.key+': '+selectedSupport(p).reason:p.key+': export Tier III.').join(' ')+' Verifica RX, CC, slot e limiti prima di scaricare il YAML.';
  button.title=help;$('cp-export-help').textContent=help;
  $('cp-bundle').textContent=unsupported.length?'Pacchetto profili ZIP':'Pacchetto codeplug ZIP';
  updateMergeAvailability();
}
function checkCodeplug(){
  const result=DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions());
  if(result.ready){
    try{DMRMerge.verifyAddition(result.yaml);}
    catch(e){result.ready=false;result.errors.push(e.message);result.document=null;result.yaml=null;}
  }
  const conventional=result.audit.filter(a=>a.mode==='conventional');
  $('cp-status').replaceChildren(node('h3',result.ready?(result.runtime_compatible===false?'Codeplug valido per editor · tabella oltre il limite del firmware corrente':'Codeplug RX pronto per l’importazione')+(result.audit.some(a=>a.mode==='conventional')?' · include DMR convenzionale':''):result.unsupported.length?'Selezione non compatibile con RadioFoundry':'Codeplug da completare'),...conventional.map(a=>node('p',a.network+': '+a.carriers.length+' portanti → '+a.channels.length+' canali DMR · '+a.zones+' zone · '+a.talkgroups+' TG · '+a.group_lists+' liste RX.')),...result.audit.filter(a=>a.mode==='capacity_plus').map(a=>node('p',a.name+': Capacity Plus sperimentale · sito '+a.sites.join(', ')+' · '+a.entries.length+' ripetitori · rest channel dinamico · RX-only.')),...result.errors.map(e=>node('p',e,{className:'error'})),...result.warnings.map(w=>node('p',w,{className:'form-note'})));
  result.audit.filter(a=>a.mode==='tier3').forEach(a=>{
    const profiles=a.profiles||[];
    $('cp-status').append(node('p',a.name+': '+profiles.length+' sistemi · '+a.entries.length+' LCN selezionati · '+profiles.reduce((n,p)=>n+p.entries.length,0)+' voci esplicite · '+profiles.reduce((n,p)=>n+p.covered.length,0)+' LCN da piano.'));
    profiles.forEach(p=>$('cp-status').append(node('p',p.name+': '+p.entries.length+' voci, '+p.entries.filter(e=>e.control).length+' controlli; '+(a.site_policy==='any'?'whitelist aperta':'siti '+p.sites.join(', '))+'.',{className:'form-note'})));
    profiles.forEach(p=>{const f=p.fixedPlan;$('cp-status').append(node('p',p.name+': chiamate a tutti '+(a.calls.allCalls?'Sì':'No')+', emergenze '+(a.calls.emergencyAny?'Sì':'No')+', tutti i gruppi '+(a.calls.followAll?'Sì':'No')+', private '+(a.calls.privateCalls?'Sì':'No')+'. '+(f?'Piano: TX '+(f.planBaseHz/1e6).toFixed(5)+' MHz · primo LCN '+f.planFirstLcn+' · passo '+p.planEvidence.step_hz/1000+' kHz · duplex '+(f.planSplitHz/1e6).toFixed(5)+' MHz · TX sotto RX '+(f.planTxLow?'Sì':'No')+' · non imparare '+(f.planNoLearn?'Sì':'No')+'.':'Piano fisso assente: frequenza iniziale vuota.'),{className:'form-note'}));});
  });
  let statusRecords=result.errors.length+result.warnings.length+conventional.length;
  result.audit.filter(a=>a.identifiers).forEach(a=>{
    const ids=a.identifiers;
    $('cp-status').append(node('p',a.name+': '+ids.tg.length+' TG/All Call · '+ids.radios.length+' contatti individuali · '+ids.excluded.length+' identificativi esclusi. Le TGL contengono solo destinazioni di gruppo.'));
    ids.excluded.slice(0,50).forEach(r=>$('cp-status').append(node('p',r.id+': '+r.reason,{className:'form-note'})));
    if(ids.excluded.length>50)$('cp-status').append(node('p','Altre '+(ids.excluded.length-50)+' esclusioni nel rapporto Verifica.json del pacchetto.',{className:'form-note'}));
    statusRecords+=1+Math.min(ids.excluded.length,50)+(ids.excluded.length>50?1:0);
  });
  limitRecords($('cp-status'),statusRecords);
  return result;
}
function selectedProfiles(){const selection=codeplugSelection();return {...CP,selection,export_options:codeplugOptions(),export_target:{name:'RadioFoundry · Tier III e DMR convenzionale',networks:selection.map(s=>({key:s.key,...DMRCodeplug.targetSupport(CP.networks.find(p=>p.key===s.key),s)}))},networks:CP.networks.filter(p=>selection.some(s=>s.key===p.key))};}
$('cp-preview').onclick=checkCodeplug;
$('cp-trunk-catalog').onclick=()=>{const r=DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions());download('Trunk_Networks.json',[JSON.stringify({schema:'dmranalyzer.trunk-catalog.v1',networks:r.trunk_networks},null,2)],'application/json');};
$('cp-manual').onclick=()=>{const r=checkCodeplug();if(r.ready)download('Aggiunta_manuale_RadioFoundry.md',[DMRCodeplug.instructions(r)],'text/markdown;charset=utf-8');};
$('cp-profile').onclick=()=>download('DMRAnalyzer_Profili_selezionati.json',[JSON.stringify(selectedProfiles(),null,2)],'application/json');
$('cp-yaml').onclick=()=>{const r=checkCodeplug();if(r.ready)download(r.audit.some(a=>a.mode==='capacity_plus')?'DMRAnalyzer_CapacityPlus_experimental_RX.yaml':'DMRAnalyzer_RadioFoundry_RX.yaml',[r.yaml],'text/yaml;charset=utf-8');};
$('cp-bundle').onclick=()=>{
  const result=checkCodeplug();
  const entries={'Trunk_Networks.json':JSON.stringify({schema:'dmranalyzer.trunk-catalog.v1',networks:result.trunk_networks},null,2),'Network_Profile.json':JSON.stringify(selectedProfiles(),null,2),'Verifica.json':JSON.stringify({target:'RadioFoundry',...result,document:undefined,yaml:undefined},null,2),
    'LEGGIMI.txt':(result.ready?(result.audit.some(a=>a.mode==='conventional')?'Include reti esportate come DMR convenzionale RX: nessun inseguimento trunking Capacity Plus/Connect Plus. Ogni slot genera un canale; più TG generano liste RX.\n':'')+'Importa RadioFoundry_RX.yaml tramite Open File nel Codeplug Editor. E un profilo SOLO ASCOLTO.\nL’importazione sostituisce le tabelle dell’editor: conserva prima una copia del codeplug aperto.\nK/PSN, frequenze TX, Radio ID proprio e RoIP non sono ricavati dai log. I Key ID voce restano diagnostica.\nLe mappe provvisorie richiedono verifica; un’importazione corretta non certifica compatibilita via radio.\n':'Nessun YAML RadioFoundry generato.\n'+result.errors.join('\n')+'\n\nNetwork_Profile.json conserva dati acquisiti, correzioni manuali e selezione delle righe. Verifica.json riporta il motivo del blocco.\n')};
  if(result.audit.some(a=>a.mode==='capacity_plus'))entries['LEGGIMI.txt']='ATTENZIONE TARGET: contiene Capacity Plus nativo sperimentale; richiede firmware/editor DM32-nxdn-p25 compatibili con capPlus. RadioFoundry standard e Capsule+ main verificati non implementano questa opzione.\n'+entries['LEGGIMI.txt'];
  if(result.ready){entries['RadioFoundry_RX.yaml']=result.yaml;entries['Aggiunta_manuale_RadioFoundry.md']=DMRCodeplug.instructions(result);}
  download('DMRAnalyzer_Codeplug.zip',zip(entries),'application/zip');
};
configureCodeplug();
function rememberCodeplug(){
  const state={__manualRows:manualChannels,__plans:manualPlans};document.querySelectorAll('#codeplug-panel input[id],#codeplug-panel select[id]').forEach(c=>{if(c.type==='file')return;state[c.id]=c.type==='checkbox'?c.checked:c.value;});
  if($('codeplug-state'))$('codeplug-state').textContent=JSON.stringify(state).replaceAll('<','\\u003c');
}
function restoreCodeplug(){
  let state;try{state=JSON.parse($('codeplug-state')?.textContent||'{}');}catch{return;}
  for(const [id,value] of Object.entries(state||{})){
    const input=$(id);if(!input||!input.closest('#codeplug-panel'))continue;
    if(input.type==='checkbox')input.checked=value===true;else if(typeof value==='string')input.value=value;
  }
  document.querySelectorAll('.cp-master-cc,.cp-lcn-cc,.cp-channel,.cp-rx').forEach(c=>c.dispatchEvent(new Event('input')));
}
restoreCodeplug();
updateCodeplugTarget();

function updateMergeAvailability(){
  const active=!!codeplugBase&&!baseLoading&&Array.from(document.querySelectorAll('.cp-net:checked')).length>0;
  for(const id of ['cp-merge-preview','cp-merge-download','cp-merge-bundle']){$(id).disabled=!active;$(id).classList.toggle('cp-unavailable',!active);}
}
function clearCodeplugBase(){
  baseGeneration++;codeplugBase=null;baseLoading=false;$('cp-base-file').value='';
  $('cp-base-status').textContent='Nessun codeplug base caricato. La base non viene conservata nei rapporti salvati.';
  $('cp-merge-status').replaceChildren();updateMergeAvailability();
}
$('cp-base-file').onchange=async()=>{
  const generation=++baseGeneration,file=$('cp-base-file').files[0];codeplugBase=null;
  $('cp-merge-status').replaceChildren();baseLoading=true;updateMergeAvailability();
  if(!file){clearCodeplugBase();return;}
  $('cp-base-status').textContent='Lettura locale del codeplug base…';
  try{
    if(file.size>32*1024*1024)throw Error('La base supera 32 MiB.');
    const bytes=await file.arrayBuffer();if(generation!==baseGeneration)return;
    codeplugBase=DMRMerge.loadBase(file.name,bytes);
    $('cp-base-status').textContent=file.name+' · '+codeplugBase.format.toUpperCase()+' · '+codeplugBase.summary.channels+' canali · '+codeplugBase.summary.contacts+' contatti · '+codeplugBase.summary.zones+' zone · '+codeplugBase.summary.systems+' sistemi. Base pronta per la fusione.';
  }catch(e){if(generation===baseGeneration)$('cp-base-status').textContent='Base non caricata: '+e.message;}
  finally{if(generation===baseGeneration){baseLoading=false;updateMergeAvailability();}}
};
$('cp-base-clear').onclick=clearCodeplugBase;
function previewCodeplugMerge(){
  const area=$('cp-merge-status');area.replaceChildren();
  try{
    if(!codeplugBase||baseLoading)throw Error('Carica il codeplug base.');
    const additions=checkCodeplug();if(!additions.ready)throw Error('Completa la selezione delle reti: consulta gli errori nel riquadro codeplug.');
    const result=DMRMerge.merge(codeplugBase,additions.yaml,additions.merge_options),audit=result.audit;
    const labels={channels:'Canali',contacts:'Contatti',rxLists:'Liste RX',zones:'Zone',systems:'Sistemi',dtmfContacts:'Contatti DTMF',aprs:'APRS'};
    const container=node('div',undefined,{className:'scroll'});container.append(table(['Tabella','Base','Aggiunti','Totale'],Object.entries(labels).map(([key,label])=>[label,audit.before[key],audit.added[key],audit.after[key]])));
    area.append(node('h3',(audit.runtime_compatible===false?'Codeplug unito valido per editor · verifica tabella firmware · ':'Codeplug unito pronto · ')+result.format.toUpperCase()),container);
    area.append(node('p','Impostazioni della radio conservate dalla base. Nessun contatto viene unificato soltanto perché ha lo stesso ID numerico.'));
    audit.renamed.forEach(r=>area.append(node('p',r.table+': '+r.from+' → '+r.to,{className:'form-note'})));
    audit.warnings.forEach(w=>area.append(node('p',w,{className:'form-note'})));
    limitRecords(area,audit.renamed.length+audit.warnings.length+1);return result;
  }catch(e){area.append(node('p','Fusione non disponibile: '+e.message,{className:'error'}));return null;}
}
$('cp-merge-preview').onclick=previewCodeplugMerge;
$('cp-merge-download').onclick=()=>{
  const result=previewCodeplugMerge();if(result)download(result.filename,[result.bytes||result.text],result.format==='bin'?'application/octet-stream':'text/yaml;charset=utf-8');
};
$('cp-merge-bundle').onclick=async()=>{
  const result=previewCodeplugMerge();if(!result)return;
  const entries={[result.filename]:result.bytes||result.text,'Fusione.json':JSON.stringify(result.audit,null,2),
    'Reti_aggiunte.json':JSON.stringify(selectedProfiles(),null,2),
    'LEGGIMI.txt':'Apri '+result.filename+' in RadioFoundry con Open File. Contiene la base e le aggiunte selezionate.\nConserva una copia del codeplug originale. Le nuove reti sono RX-only; le impostazioni dei canali preesistenti restano quelle della base.\nLa base BIN conserva l’immagine nativa; la base YAML mantiene i dati del file, nei limiti del formato e dell’importatore RadioFoundry.\nFusione.json riepiloga conteggi, rinomine e avvisi senza esportare credenziali.\n'};
  const additions=DMRCodeplug.assemble(CP,codeplugSelection(),codeplugOptions());
  entries['Trunk_Networks.json']=JSON.stringify({schema:'dmranalyzer.trunk-catalog.v1',networks:additions.trunk_networks},null,2);
  entries['Aggiunta_manuale_RadioFoundry.md']=DMRCodeplug.instructions(additions);
  entries['Verifica.json']=JSON.stringify({...additions,document:undefined,yaml:undefined},null,2);
  try{
    if(result.format==='bin')entries['LEGGIMI.txt']+='Apri direttamente questo ZIP nel Codeplug Editor RadioFoundry. Contiene un’immagine di codeplug modificata, non un backup fisico completo: non usare Restore del flasher.\n';
    download('DMRAnalyzer_Fusione.zip',result.format==='bin'?[await DMRMerge.bundle(result,entries)]:zip(entries),'application/zip');
  }catch(e){$('cp-merge-status').append(node('p','Pacchetto non generato: '+e.message,{className:'error'}));}
};
clearCodeplugBase();

$('codeplug-panel').addEventListener('input',()=>{$('cp-merge-status').replaceChildren();});
$('codeplug-panel').addEventListener('change',()=>{$('cp-merge-status').replaceChildren();});

function tetraDetails(value,box){
  $('detail-title').textContent=value==='all'?'Celle con identità osservata':siteName(value);
  const cells=value==='all'?sourceNodes():current.nodes.filter(n=>n.site===Number(value));
  cells.forEach(n=>{
    const p=node('p');p.append(node('b',siteName(n)+' · '+n.freq_mhz+' MHz '),badge(n.tag),node('br'),node('span','MCC '+n.mcc+' / MNC '+n.mnc+' · CC '+(n.cc??'?')+' · SYSINFO '+count(n.sysinfo_count)+' · SYNC '+count(n.sync_count)));box.append(p);
    if(value==='all')return;
    box.append(node('p','Servizi: '+(n.services.join(', ')||'non acquisiti')),node('p','Integrità: PASSED del logger; CRC TETRA non ricalcolato.'),node('p','Annunciato da: '+(n.announced_by.map(siteName).join(', ')||'nessuno osservato')));
    const edges=current.edges.filter(e=>e.source===n.site);
    const wrap=node('div',undefined,{className:'scroll'});wrap.append(table(['Neighbor','CELL locale','Portante','RX MHz','Stato','Osservazioni'],edges.map(e=>[siteName(e.destination),e.local_cell_ids.join(', '),e.carrier,e.freq_mhz,badge(e.tag),count(e.count)])));box.append(wrap);
    if(!edges.length)box.append(node('p','Nessun annuncio Neighbor attribuibile a questa cella nella cattura.'));
  });
}
function renderTetra(){
  const t=current.tetra,box=$('tetra-data');box.replaceChildren();
  box.append(node('p','Identità rete: MCC '+current.mcc+' / MNC '+current.mnc+'. LA è una Location Area; CELL è un indice Neighbor locale alla sorgente.'));
  box.append(table(['Messaggio broadcast/MAC','Righe PASSED'],Object.entries(t.message_types).map(([k,v])=>[k,count(v)])));
  box.append(node('h3','Eventi del logger'),table(['Evento','Righe'],Object.entries(t.event_types).map(([k,v])=>[k,count(v)])));
  box.append(node('p',count(t.event_rows)+' righe eventi · '+count(t.unique_events_per_file)+' ID evento distinti per file · '+count(t.encrypted_event_rows)+' righe evento marcate cifrate. Le righe di aggiornamento durata non sono chiamate distinte.'));
  box.append(node('p','Inventario della segnalazione e dei servizi annunciati. Payload voce/dati protetti e autenticazione non vengono interpretati. Frequenze TX e dettagli non stampati restano sconosciuti.',{className:'form-note'}));
  limitRecords(box,Object.keys(t.message_types).length+Object.keys(t.event_types).length);
}
