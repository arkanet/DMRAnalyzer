const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../dmranalyzer/web/codeplug.js');
const CP=globalThis.DMRCodeplug;
function network(net=1){
  return {key:'HUGE:'+net,model:'HUGE',network_id:net,verified_topology:true,brand:'Synthetic',
    sites:[1,2].map((site,i)=>({site,received:true,tag:'R',channel_status:'announced',channel:10+i*2,freq_hz:420100000+i*25000,cc:site,
                              access:[{par:3,registration_required:true,count:4}],aloha_fids:{0:4}})),
    traffic_channels:[],talkgroups:[{id:40,sites:[1],label:'TG40'},{id:164,sites:[2],label:'TG164'},
                                  {id:9999,sites:[1],label:'All Call custom'},{id:16777213,sites:[1],label:'All Call locale'},{id:16777215,sites:[1],label:'All Call sistema'}],
    contacts:[{id:1001,sites:[1]},{id:40,sites:[1]}]};
}
function run(n=network(),options={},sites){return CP.assemble({networks:[n]},[{key:n.key,sites:sites||n.sites.map(s=>s.site)}],options);}

test('editable network name, role and TX preserve identity and acquired evidence',()=>{
  const n=network(),before=structuredClone(n);
  const selected={key:n.key,name:'Rete di prova',channelEdits:[{id:'master:1',enabled:true,control:false,txHz:410100000}]};
  const r=CP.assemble({networks:[n]},[selected],{});
  assert.equal(r.ready,true,r.errors.join('\n'));
  const s=r.document.radioFoundry.systems[0];assert.equal(s.name,'Rete di prova');assert.equal(s.settings.net,1);
  assert.equal(s.entries.find(e=>e.chan===10).control,false);assert.equal(s.entries.find(e=>e.chan===10).txHz,'410.10000 MHz');
  assert.equal(s.entries.find(e=>e.chan===12).control,true);assert.ok(s.entries.every(e=>parseFloat(e.txHz)>0));
  assert.equal(r.document.zones[0].name,'Rete di prova');assert.equal(r.audit[0].detected_name,'HUGE NET 1');
  assert.equal(r.audit[0].corrections[0].original.control,true);assert.deepEqual(n,before);
  assert.equal(run().document.radioFoundry.systems[0].name,'HUGE NET 1');
  n.detected_name='Nome rilevato';assert.equal(run(n).document.radioFoundry.systems[0].name,n.detected_name);
  const unicode=CP.assemble({networks:[n]},[{key:n.key,name:'日本語ネットワーク名'}],{}).document.radioFoundry.systems[0].name;
  assert.ok(new TextEncoder().encode(unicode).length<=16);assert.ok(!unicode.includes('\uFFFD'));
});
test('role edits cannot promote a predicted traffic row to verified evidence',()=>{
  const n=network();n.traffic_channels=[{site:1,channel:100,freq_mhz:'421.00000',tag:'P'}];
  const id=CP.channelRows(n).find(r=>!r.control).id;
  const choices=[{key:n.key,channelEdits:[{id,enabled:true,control:true}]}];
  const r=CP.assemble({networks:[n]},choices,{allowProvisional:true});assert.equal(r.ready,true);
  assert.equal(r.audit[0].corrections[0].original.tag,'P');assert.equal(r.audit[0].corrections[0].original.control,false);
  const excluded=CP.assemble({networks:[n]},choices,{});
  assert.ok(!excluded.ready||!excluded.document.radioFoundry.systems[0].entries.some(e=>e.chan===100));
});
test('empty/zero/off-grid TX, invalid roles and removing every control are rejected',()=>{
  for(const txHz of [0,null,-1,410100001]){
    const n=network(),r=CP.assemble({networks:[n]},[{key:n.key,channelEdits:[{id:'master:1',enabled:true,txHz}]}],{});
    assert.equal(r.ready,false);assert.equal(r.yaml,null);
  }
  const n=network();
  for(const edits of [[{id:'master:1',enabled:true,control:'false'}],n.sites.map(s=>({id:'master:'+s.site,enabled:true,control:false}))])assert.equal(CP.assemble({networks:[n]},[{key:n.key,channelEdits:edits}],{}).ready,false);
});
test('identifier audit distinguishes TG, private, reserved, uncertain and All Call without invented global call',()=>{
  const n=network();n.talkgroups=n.talkgroups.filter(r=>r.id!==0xFFFFFF);n.contacts.push({id:0xFFFFFE,sites:[1]});
  n.unclassified_destinations=[{id:555,sites:[1]}];n.talkgroups.push({...n.talkgroups[0]});
  const r=run(n,{privateContacts:true});assert.equal(r.ready,true);assert.equal(r.document.radioFoundry.systems[0].settings.allCalls,true);
  const contacts=r.document.contacts.map(c=>c.dmr);
  assert.equal(contacts.filter(c=>c.number===40&&c.type==='GroupCall').length,1);
  assert.equal(contacts.filter(c=>c.number===40&&c.type==='PrivateCall').length,1);
  assert.ok(!contacts.some(c=>[555,0xFFFFFE,0xFFFFFF].includes(c.number)));
  assert.equal(r.audit[0].identifiers.excluded.length,2);
  assert.ok(r.audit[0].identifiers.mapping.filter(r=>r.kind==='radio').every(r=>!r.group_list_member));
});
test('a decoder-only unconfirmed TG is optional and its exclusion stays visible',()=>{
  const n=network();n.talkgroups.push({id:123456,sites:[1],kind:'talkgroup',export_default:false,evidence_level:'unconfirmed_decoder'});
  const omitted=run(n);assert.equal(omitted.ready,true);assert.ok(!omitted.document.contacts.some(c=>c.dmr.number===123456));
  assert.ok(omitted.audit[0].identifiers.excluded.some(r=>r.id===123456));
  const included=run(n,{weakIdentifiers:true});assert.equal(included.ready,true);assert.ok(included.document.contacts.some(c=>c.dmr.number===123456));
});
test('manual instructions include actual edited LCN flags and TX without converting local All Call',()=>{
  const n=network(),r=CP.assemble({networks:[n]},[{key:n.key,name:'Rete prova',channelEdits:[{id:'master:1',enabled:true,control:false,txHz:410100000}]}],{});
  const md=CP.instructions(r);assert.match(md,/Rete prova/);assert.match(md,/HUGE:1/);
  assert.match(md,/\| 10 \| No \| 420.10000 \| 410.10000 \| 1 \| Manuale \|/);
  assert.match(md,/16777213 \| GroupCall/);assert.match(md,/16777215 \| AllCall/);
  assert.match(md,/Liste TG/);assert.match(md,/Canali e zone/);
});

test('one logical network, RX-only at both system and channel levels',()=>{
  const r=run(network(),{privateContacts:true});assert.equal(r.ready,true,r.errors.join('\n'));
  assert.equal(r.document.radioFoundry.systems.length,1);
  const s=r.document.radioFoundry.systems[0];assert.equal(s.transmit,false);assert.equal(s.ownId,0);assert.equal(s.authenticates,false);
  assert.equal(s.settings.noRoaming,false);assert.equal(s.settings.registerTalkgroups,false);assert.equal(s.settings.ipGateway,false);
  assert.deepEqual(s.settings.sites,[1,2]);assert.equal(s.entries.length,2);assert.ok(s.entries.every(e=>e.txHz===e.rxHz));
  assert.ok(r.document.channels.every(c=>c.dmr.rxOnly&&c.dmr.radioFoundry.transmit===false));assert.deepEqual(r.document.radioIDs,[]);
});
test('same numeric radio/TG IDs and identical TGs across networks stay separate',()=>{
  const a=network(1),b=network(2),r=CP.assemble({networks:[a,b]},[{key:a.key},{key:b.key}],{privateContacts:true});
  assert.equal(r.ready,true);const contacts=r.document.contacts.map(c=>c.dmr);assert.equal(new Set(contacts.map(c=>c.id)).size,contacts.length);
  assert.equal(contacts.filter(c=>c.number===40).length,4);
  r.document.groupLists.forEach(g=>assert.ok(g.contacts.every(id=>id.startsWith(g.id.split('_grp')[0])&&!id.includes('_r40'))));
});
test('custom/local All Call destinations retain their number instead of becoming 0xFFFFFF',()=>{
  const r=run();const cs=r.document.contacts.map(c=>c.dmr);
  assert.equal(cs.find(c=>c.number===9999).type,'GroupCall');assert.equal(cs.find(c=>c.number===16777213).type,'GroupCall');
  assert.equal(cs.find(c=>c.number===16777215).type,'AllCall');
});
test('site subset limits channels, contacts and TG membership to selected site',()=>{
  const r=run(network(),{privateContacts:true},[1]);assert.equal(r.ready,true);
  assert.equal(r.document.radioFoundry.systems[0].entries.length,1);
  assert.ok(!r.document.contacts.some(c=>c.dmr.number===164));
});
test('lists split at 32 without dropping TGs',()=>{
  const n=network();n.talkgroups=Array.from({length:70},(_,i)=>({id:i+1,sites:[1],label:''}));const r=run(n);
  assert.equal(r.ready,true);assert.deepEqual(r.document.groupLists.map(g=>g.contacts.length),[32,32,6]);assert.equal(r.document.contacts.length,70);
});
test('candidate maps require an explicit choice',()=>{
  const n=network();n.sites[0].channel_status='candidate';assert.equal(run(n).ready,false);assert.equal(run(n,{allowProvisional:true}).ready,true);
});
test('conflicts block export while complete tables preserve all controls and mappings',()=>{
  const a=network();a.sites[1].channel=a.sites[0].channel;assert.equal(run(a).ready,false);
  const b=network();b.sites=Array.from({length:5},(_,i)=>({...b.sites[0],site:i+1,channel:10+i,freq_hz:420100000+i*12500}));assert.equal(run(b).ready,true);assert.equal(run(b).runtime_controls_complete,false);
  const c=network();c.traffic_channels=Array.from({length:7},(_,i)=>({site:1,channel:100+i,freq_mhz:(421+i*.0125).toFixed(5)}));assert.equal(run(c,{allowProvisional:true}).ready,true);assert.equal(run(c,{allowProvisional:true}).runtime_table_complete,false);
});
test('missing CC blocks the export until explicitly provided',()=>{
  const n=network();n.sites[0].cc=null;assert.equal(run(n).ready,false);
  const r=CP.assemble({networks:[n]},[{key:n.key,colorCode:5}],{});assert.equal(r.ready,true);assert.ok(r.document.radioFoundry.systems[0].entries.every(e=>e.cc===5));
});
test('inventory-only, non-Tier-III and excess private contacts never silently pass',()=>{
  const n=network();n.verified_topology=false;assert.equal(run(n).ready,false);
  const m=network();m.contacts=Array.from({length:1025},(_,i)=>({id:i+1,sites:[1]}));assert.equal(run(m,{privateContacts:true}).ready,false);assert.equal(run(m).ready,true);
});
test('PAR category and omitted provisional traffic are explicit',()=>{
  const n=network();n.sites[0].access=[{par:1}];n.sites[1].access=[{par:2}];assert.equal(run(n).ready,false);
  const m=network();m.traffic_channels=[{site:1,channel:100,freq_mhz:'421.0'}];const r=run(m);assert.equal(r.ready,true);assert.equal(r.audit[0].omitted.length,1);assert.ok(r.warnings.some(w=>w.includes('esclusi')));
});
test('model ranges, receive grid and empty non-monitor lists do not create misleading exports',()=>{
  const a=network(9);assert.equal(run(a).ready,false);
  const b=network();b.sites[0].freq_hz=420100125;assert.equal(run(b).ready,false);
  const c=network();c.talkgroups=[];assert.equal(run(c,{monitor:false}).ready,false);assert.equal(run(c,{monitor:true}).ready,true);
});
test('master and per-LCN CC overrides are independent, including zero and observed payload CC',()=>{
  const n=network();
  n.traffic_channels=[{site:1,channel:100,freq_mhz:'421.00000'},{site:1,channel:101,freq_mhz:'421.01250',cc:4},{site:2,channel:102,freq_mhz:'422.00000'}];
  const choice={key:n.key,siteColorCodes:[{site:1,colorCode:9}],channelColorCodes:[{site:1,channel:100,rxHz:421000000,colorCode:0},{site:2,channel:102,rxHz:422000000,colorCode:7}]};
  const r=CP.assemble({networks:[n]},[choice],{allowProvisional:true});assert.equal(r.ready,true,r.errors.join('\n'));
  const e=Object.fromEntries(r.audit[0].entries.map(e=>[e.channel,e]));
  assert.equal(e[10].cc,9);assert.equal(e[12].cc,2);assert.equal(e[100].cc,0);assert.equal(e[101].cc,4);assert.equal(e[102].cc,7);
  assert.equal(e[100].color_code_sources[0].source,'manual_lcn');assert.equal(e[101].color_code_sources[0].source,'received_channel');
  assert.equal(r.document.radioFoundry.systems[0].settings.colorCode,9);
  assert.equal(r.document.radioFoundry.systems[0].entries.find(e=>e.chan===100).cc,0);
});
test('a missing payload CC inherits the edited master without touching another site',()=>{
  const n=network();n.traffic_channels=[{site:1,channel:100,freq_mhz:'421.00000'},{site:2,channel:101,freq_mhz:'422.00000'}];
  const r=CP.assemble({networks:[n]},[{key:n.key,siteColorCodes:[{site:1,colorCode:8}]}],{allowProvisional:true});
  assert.equal(r.ready,true);assert.equal(r.audit[0].entries.find(e=>e.channel===100).cc,8);assert.equal(r.audit[0].entries.find(e=>e.channel===101).cc,2);
});
test('invalid, conflicting and out-of-selection CC edits block the YAML',()=>{
  const n=network();
  for(const choice of [
    {key:n.key,siteColorCodes:[{site:1,colorCode:16}]},
    {key:n.key,siteColorCodes:[{site:1,colorCode:1.5}]},
    {key:n.key,siteColorCodes:[{site:1,colorCode:1},{site:1,colorCode:2}]},
    {key:n.key,sites:[1],siteColorCodes:[{site:2,colorCode:1}]},
    {key:n.key,channelColorCodes:[{site:1,channel:100,rxHz:421000000,colorCode:-1}]},
    {key:n.key,channelColorCodes:[{site:1,channel:100,rxHz:421000000,colorCode:1},{site:1,channel:100,rxHz:421000000,colorCode:2}]}
  ]){const r=CP.assemble({networks:[n]},[choice],{});assert.equal(r.ready,false);assert.equal(r.yaml,null);}
});
test('CC edits stay in their network and never mutate received profile data',()=>{
  const a=network(1),b=network(2),before=structuredClone(a);
  const r=CP.assemble({networks:[a,b]},[{key:a.key,siteColorCodes:[{site:1,colorCode:0}]},{key:b.key}],{});
  assert.equal(r.ready,true);assert.equal(r.document.radioFoundry.systems[0].entries[0].cc,0);assert.equal(r.document.radioFoundry.systems[1].entries[0].cc,1);assert.deepEqual(a,before);
});

test('stable row edits correct LCN/RX, preserve CC inheritance and original evidence',()=>{
  const n=network(),before=structuredClone(n);
  n.traffic_channels=[{site:1,channel:100,freq_mhz:null}];
  const original=structuredClone(n),rows=CP.channelRows(n);
  const r=CP.assemble({networks:[n]},[{key:n.key,sites:[1],channelEdits:[
    {id:'master:1',enabled:true,channel:20,rxHz:420200000,colorCode:0},
    {id:rows.find(r=>!r.control).id,enabled:true,channel:101,rxHz:421000000}
  ]}],{allowProvisional:true});
  assert.equal(r.ready,true,r.errors.join('\n'));
  assert.deepEqual(r.audit[0].entries.map(e=>[e.channel,e.rx,e.cc]),[[20,420200000,0],[101,421000000,0]]);
  assert.equal(r.audit[0].corrections.length,2);assert.equal(r.audit[0].corrections[0].original.channel,before.sites[0].channel);
  assert.deepEqual(n,original);
});
test('unknown master can be completed and selected while individual traffic rows can be excluded',()=>{
  const n=network();n.sites[0].channel=null;n.sites[0].freq_hz=null;n.sites[0].channel_status='unknown';
  n.traffic_channels=[{site:1,channel:100,freq_mhz:null}];
  const rows=CP.channelRows(n),traffic=rows.find(r=>!r.control);
  const choice={key:n.key,sites:[1],channelEdits:[{id:'master:1',enabled:true,channel:22,rxHz:421500000},{id:traffic.id,enabled:false,channel:null,rxHz:null,colorCode:99}]};
  const r=CP.assemble({networks:[n]},[choice],{allowProvisional:true});
  assert.equal(r.ready,true,r.errors.join('\n'));assert.equal(r.audit[0].entries.length,1);
  assert.equal(r.audit[0].omitted[0].reason,'riga deselezionata');
  choice.channelEdits[1].enabled=true;assert.equal(CP.assemble({networks:[n]},[choice],{allowProvisional:true}).ready,false);
});
test('row edits reject malformed, duplicate, foreign and off-grid channels',()=>{
  const n=network();
  for(const rows of [
    [{id:'master:1',enabled:true,channel:0,rxHz:420100000}],
    [{id:'master:1',enabled:true,channel:1.5,rxHz:420100000}],
    [{id:'master:1',enabled:true,channel:10,rxHz:420100001}],
    [{id:'master:2',enabled:true,channel:10,rxHz:420100000}],
    [{id:'missing',enabled:true,channel:10,rxHz:420100000}],
    [{id:'master:1',enabled:true},{id:'master:1',enabled:false}]
  ])assert.equal(CP.assemble({networks:[n]},[{key:n.key,sites:[1],channelEdits:rows}],{allowProvisional:true}).ready,false);
});
test('PAR 00/01/10/11 stays distinct from the radio category A/B',()=>{
  const n=network(),before=structuredClone(n);
  for(const [par,ready,category] of [[0,false,null],[1,true,'a'],[2,true,'b'],[3,true,'a']]){
    const r=CP.assemble({networks:[n]},[{key:n.key,par}],{});
    assert.equal(r.ready,ready,r.errors.join('\n'));assert.equal(r.audit[0].par.override,par);
    if(ready)assert.equal(r.document.radioFoundry.systems[0].settings.category,category);
  }
  assert.equal(CP.assemble({networks:[n]},[{key:n.key,par:1,category:'b'}],{}).ready,false);
  assert.equal(CP.assemble({networks:[n]},[{key:n.key,par:4}],{}).ready,false);assert.deepEqual(n,before);
});
test('editable non-Tier-III rows do not turn Capacity Plus into a Tier III export',()=>{
  const n=network();n.key='CAPACITY_PLUS:FILE-test';n.model='CAPACITY_PLUS';n.verified_topology=false;
  n.sites[0].channel=null;n.traffic_channels=[{site:1,channel:1,freq_mhz:null}];
  assert.equal(CP.channelRows(n).find(r=>!r.control).rxHz,null);
  const choice={key:n.key,sites:[1],channelEdits:[{id:'master:1',enabled:true,channel:5,rxHz:421700000}]};
  const r=CP.assemble({networks:[n]},[choice],{allowProvisional:true});assert.equal(r.ready,false);assert.equal(r.yaml,null);
  assert.ok(r.errors.some(e=>e.includes('RX MHz mancante')));
  assert.equal(r.unsupported.length,0);assert.equal(r.audit[0].mode,'conventional');
});

test('protocol incompatibility is separate from unverified Tier III and missing fields',()=>{
  const t=network();t.verified_topology=false;
  assert.equal(CP.targetSupport(t).tier3,true);
  assert.match(run(t).errors[0],/Identità o topologia Tier III non verificata/);
  const inventory={...network(),protocol:'INVENTORY',verified_topology:false};
  assert.equal(CP.targetSupport(inventory).tier3,false);assert.match(run(inventory).errors[0],/Inventario/);
  assert.equal(CP.targetSupport({...network(),protocol:'UNKNOWN_PROTOCOL'}).supported,false);
  const incomplete=network();incomplete.sites[0].channel=null;
  const r=run(incomplete);assert.equal(r.unsupported.length,0);assert.match(r.errors.join(' '),/LCN o frequenza non determinati/);
});
test('manual fields and verified flags never convert proprietary families to Tier III',()=>{
  for(const protocol of ['CAPACITY_PLUS','CONNECT_PLUS']){
    const n={...network(),protocol,verified_topology:true};
    const support=CP.targetSupport(n);assert.equal(support.tier3,false);assert.equal(support.supported,true);assert.equal(support.mode,'conventional');
    const r=CP.assemble({networks:[n]},[{key:n.key,par:3,category:'a',sites:[1],channelEdits:[{id:'master:1',enabled:true,channel:1,rxHz:422750000,colorCode:14}]}],{allowProvisional:true});
    assert.equal(r.ready,true,r.errors.join(' '));assert.equal(r.document.radioFoundry.systems.length,0);
    assert.equal(r.audit[0].mode,'conventional');assert.equal(r.document.zones.length,1);
  }
  const a=network(),b={...network(2),protocol:'CONNECT_PLUS'};
  const result=CP.assemble({networks:[a,b]},[{key:a.key},{key:b.key}],{});
  assert.equal(result.ready,true,result.errors.join(' '));assert.equal(result.document.radioFoundry.systems.length,1);assert.equal(result.audit.length,2);
});

function cap(key='CAPACITY_PLUS:FILE-alpha'){
  const n=network();n.key=key;n.model='CAPACITY_PLUS';n.protocol='CAPACITY_PLUS';n.verified_topology=false;
  n.sites=n.sites.slice(0,1);n.sites[0].channel=null;return n;
}
test('Capacity Plus single TG creates RX channels, zone and contact without a trunk system',()=>{
  const n=cap();n.talkgroups=[{id:40,sites:[1]}];const before=structuredClone(n),r=run(n);
  assert.equal(r.ready,true,r.errors.join(' '));const d=r.document;
  assert.equal(d.radioFoundry.systems.length,0);assert.equal(d.channels.length,2);assert.equal(d.zones.length,1);
  assert.deepEqual(d.channels.map(c=>c.dmr.timeSlot),['TS1','TS2']);assert.equal(d.contacts.length,1);assert.equal(d.groupLists.length,0);
  assert.ok(d.channels.every(c=>c.dmr.rxOnly&&c.dmr.colorCode===1&&c.dmr.contact===d.contacts[0].dmr.id&&!c.dmr.groupList&&!c.dmr.radioFoundry.mode));
  assert.deepEqual(d.zones[0].A,d.channels.map(c=>c.dmr.id));assert.deepEqual(n,before);
});
test('multiple network TGs create RX lists, keeping radio IDs and custom All Call distinct',()=>{
  const n=cap(),r=run(n,{privateContacts:true});assert.equal(r.ready,true);
  const d=r.document;assert.equal(d.groupLists.length,1);
  assert.equal(d.groupLists[0].contacts.length,4); // Site 2's TG 164 is excluded.
  assert.ok(d.channels.every(c=>c.dmr.groupList===d.groupLists[0].id&&c.dmr.contact));
  assert.ok(d.groupLists[0].contacts.every(ref=>!ref.includes('_r')));
  assert.equal(d.contacts.find(c=>c.dmr.number===9999).dmr.type,'GroupCall');assert.equal(d.contacts.find(c=>c.dmr.number===16777215).dmr.type,'AllCall');
});
test('physical carrier duplicates collapse while slot edits and missing LCN are respected',()=>{
  const n=cap();n.traffic_channels=[{site:1,channel:1,freq_mhz:'420.10000',tag:'R'}];
  const rows=CP.channelRows(n),r=CP.assemble({networks:[n]},[{key:n.key,sites:[1],channelEdits:rows.map(row=>({id:row.id,enabled:true,slots:[2]}))}],{});
  assert.equal(r.ready,true,r.errors.join(' '));assert.equal(r.document.channels.length,1);assert.equal(r.document.channels[0].dmr.timeSlot,'TS2');
  assert.equal(r.audit[0].carriers[0].origins.length,2);
});
test('missing or invalid conventional RX/CC/slots block export until completed or excluded',()=>{
  const n=cap();n.traffic_channels=[{site:1,channel:1,freq_mhz:null,tag:'U'}];
  const row=CP.channelRows(n).find(r=>!r.control),choice={key:n.key,sites:[1],channelEdits:[{id:row.id,enabled:true,rxHz:null}]};
  assert.equal(CP.assemble({networks:[n]},[choice],{}).ready,false);
  choice.channelEdits[0].enabled=false;assert.equal(CP.assemble({networks:[n]},[choice],{}).ready,true);
  for(const edit of [{rxHz:421000001},{rxHz:421000000,colorCode:16},{rxHz:421000000,slots:[0]},{rxHz:421000000,slots:[1,1]}]){
    choice.channelEdits=[{id:row.id,enabled:true,...edit}];assert.equal(CP.assemble({networks:[n]},[choice],{allowProvisional:true}).ready,false);
  }
  choice.channelEdits=[{id:row.id,enabled:true,rxHz:421000000,colorCode:0,slots:[1]}];
  const r=CP.assemble({networks:[n]},[choice],{allowProvisional:true});assert.equal(r.ready,true);assert.equal(r.document.channels.at(-1).dmr.colorCode,0);
});
test('provisional conventional frequencies require acceptance and CC edits inherit per site',()=>{
  const n=cap();n.traffic_channels=[{site:1,channel:4,freq_mhz:'421.00000',tag:'P'}];
  const choice={key:n.key,sites:[1],channelEdits:[{id:'master:1',enabled:true,colorCode:0}]};
  assert.equal(CP.assemble({networks:[n]},[choice],{}).ready,false);
  const r=CP.assemble({networks:[n]},[choice],{allowProvisional:true});assert.equal(r.ready,true);assert.ok(r.document.channels.every(c=>c.dmr.colorCode===0));
});
test('conventional network namespaces and zones remain separate even with identical TG numbers',()=>{
  const a=cap(),b=cap('CAPACITY_PLUS:FILE-beta');b.protocol='CONNECT_PLUS';
  const r=CP.assemble({networks:[a,b]},[{key:a.key},{key:b.key}],{});assert.equal(r.ready,true);
  assert.equal(r.document.zones.length,2);const all=[...r.document.channels.map(c=>c.dmr.id),...r.document.contacts.map(c=>c.dmr.id),...r.document.groupLists.map(c=>c.id),...r.document.zones.map(c=>c.id)];
  assert.equal(new Set(all).size,all.length);assert.equal(r.document.contacts.filter(c=>c.dmr.number===40).length,2);
  r.document.groupLists.forEach(l=>assert.ok(l.contacts.every(id=>id.startsWith(l.id.split('_grp')[0]))));
});
test('RX list and zone chunking keep every TG/channel without silent truncation',()=>{
  const n=cap();n.talkgroups=Array.from({length:70},(_,i)=>({id:i+1,sites:[1]}));const r=run(n);
  assert.equal(r.ready,true);assert.deepEqual(r.document.groupLists.map(g=>g.contacts.length),[32,32,6]);assert.equal(r.document.channels.length,6);
  const m=cap();m.sites=Array.from({length:41},(_,i)=>({...m.sites[0],site:i+1,freq_hz:420100000+i*12500}));
  const z=run(m);assert.equal(z.ready,true);assert.deepEqual(z.document.zones.map(z=>z.A.length),[80,2]);assert.equal(z.document.channels.length,82);
});
test('conventional global channel limits are checked without applying Tier III system limits',()=>{
  const networks=Array.from({length:9},(_,i)=>cap('CAPACITY_PLUS:FILE-'+i));
  assert.equal(CP.assemble({networks},networks.map(n=>({key:n.key})),{}).ready,true);
  const n=cap();n.traffic_channels=Array.from({length:512},(_,i)=>({site:1,channel:i+1,freq_mhz:(421+i*.0125).toFixed(5),tag:'P'}));
  const r=run(n,{allowProvisional:true});assert.equal(r.ready,false);assert.ok(r.errors.some(e=>e.includes('canali: 1026 > 1024')));
});

test('Tier II carriers export fixed-slot channels with separate network contacts',()=>{
 const tier2=hz=>({key:'TIER_II:FREQ-'+hz+'-CC-7',model:'TIER_II',protocol:'TIER_II',network_id:null,verified_topology:false,brand:'Synthetic',
   sites:[{site:0,received:true,tag:'R',channel:null,freq_hz:hz,cc:7}],traffic_channels:[],talkgroups:[{id:88,sites:[0]}],contacts:[]});
 const a=tier2(446006250),b=tier2(446018750),r=CP.assemble({networks:[a,b]},[{key:a.key},{key:b.key}],{});
 assert.equal(r.ready,true,r.errors.join('\n'));assert.equal(r.document.radioFoundry.systems.length,0);
 assert.equal(r.document.contacts.length,2);assert.notEqual(r.document.contacts[0].dmr.id,r.document.contacts[1].dmr.id);
 assert.equal(r.document.channels.length,4);assert.deepEqual(r.document.channels.map(c=>c.dmr.timeSlot),['TS1','TS2','TS1','TS2']);
 assert.ok(r.document.channels.every(c=>c.dmr.rxOnly&&parseFloat(c.dmr.txFrequency)>0));
});
test('new manual channels participate in validation and preserve their origin',()=>{
 const n=network(),choice={key:n.key,manualRows:[{id:'manual:1',site:1,channel:null,rxHz:null}],interpolation:{origin:'manual_interpolation'},
   channelEdits:[{id:'manual:1',enabled:true,channel:55,rxHz:425000000,txHz:415000000,colorCode:0,control:false}]};
 const r=CP.assemble({networks:[n]},[choice],{allowProvisional:true});assert.equal(r.ready,true,r.errors.join('\n'));
 assert.equal(r.audit[0].entries.find(e=>e.channel===55).tx,415000000);assert.equal(r.audit[0].interpolation.origin,'manual_interpolation');
 assert.equal(r.audit[0].corrections[0].original.tag,'M');assert.equal(r.audit[0].corrections[0].original.rxHz,null);
 assert.equal(CP.assemble({networks:[n]},[choice],{}).ready,false);
 choice.manualRows.push({...choice.manualRows[0]});assert.equal(CP.assemble({networks:[n]},[choice],{allowProvisional:true}).ready,false);
});
test('received frequency with candidate LCN requires review before trunk export',()=>{
 const n=network();n.traffic_channels=[{site:1,channel:55,freq_mhz:'425.00000',tag:'R',channel_status:'candidate'}];
 const id=CP.channelRows(n).find(r=>!r.control).id;
 const choice={key:n.key,channelEdits:[{id,enabled:true}]};
 assert.equal(CP.assemble({networks:[n]},[choice],{}).ready,false);
 assert.equal(CP.assemble({networks:[n]},[choice],{allowProvisional:true}).ready,true);
});

test('MOTOTRBO trunk catalogue keeps edited roles, per-site numbering, TG/TGL and target limits',()=>{
 const a=cap(),b=cap('CONNECT_PLUS:12');a.network_id='FILE-synthetic';b.model=b.protocol='CONNECT_PLUS';b.network_id=12;
 a.sites[0].channel=4;b.sites[0].channel=8;
 const c=network();c.protocol='CAPACITY_MAX';c.brand='MOTOTRBO Capacity Max';
 const before=structuredClone([a,b,c]);
 const r=CP.assemble({networks:[a,b,c]},[{key:a.key,name:'CAP rest',channelEdits:[{id:'master:1',enabled:true,channel:7,txHz:410100000}]},{key:b.key},{key:c.key}],{privateContacts:true});
 assert.equal(r.ready,true,r.errors.join('\n'));assert.equal(r.trunk_networks.length,3);
 const [ca,co,cm]=r.trunk_networks;
 assert.equal(ca.protocol,'CAPACITY_PLUS');assert.equal(ca.numbering,'LCN');assert.equal(ca.name,'CAP rest');
 assert.equal(ca.identity_scope,'capture_group');assert.equal(ca.network_id,null);assert.equal(ca.capture_group,'FILE-synthetic');assert.equal(ca.entries[0].channel,7);assert.equal(ca.entries[0].role,'reference');assert.equal(ca.entries[0].tx_hz,410100000);
 assert.equal(co.protocol,'CONNECT_PLUS');assert.equal(co.numbering,'LCN');assert.equal(co.entries[0].role,'control');assert.equal(co.identity_scope,'observed_network');
 assert.equal(cm.protocol,'CAPACITY_MAX');assert.equal(cm.numbering,'LPCN');assert.equal(cm.target.native_trunk_supported,true);
 assert.equal(ca.target.native_trunk_supported,false);assert.equal(co.target.native_trunk_supported,false);
 assert.equal(r.document.radioFoundry.systems.length,1);assert.equal(ca.target.export_mode,'fixed_channel_fallback');
 assert.ok(ca.talkgroup_lists.every(l=>l.talkgroups.every(id=>ca.talkgroups.some(t=>t.id===id))));
 assert.ok(!ca.talkgroup_lists.some(l=>l.talkgroups.includes(1001)));assert.equal(ca.contacts[0].id,40);
 assert.deepEqual([a,b,c],before);assert.match(CP.instructions(r),/Trunk_Networks.json/);
 const changed=CP.assemble({networks:[a]},[{key:a.key,channelEdits:[{id:'master:1',enabled:true,control:false}]}]);
 assert.equal(changed.trunk_networks[0].entries[0].role,'traffic');assert.equal(changed.audit[0].corrections[0].selected.control,false);
 const tier2=cap();tier2.protocol=tier2.model='TIER_II';tier2.key='TIER_II:TEST';assert.equal(run(tier2).trunk_networks.length,0);
});

test('Motorola original LSN and slot survive carrier grouping and manual LCN edits',()=>{
 for(const protocol of ['CAPACITY_PLUS','CONNECT_PLUS']){
  const n=cap();n.protocol=n.model=protocol;n.network_id=protocol==='CAPACITY_PLUS'?null:12;
  n.traffic_channels=[{site:1,channel:2,lsn:4,timeslot:2,role:'rest',freq_mhz:'420.11250',cc:1,tag:'R'},
   {site:1,channel:2,lsn:3,timeslot:1,role:'traffic',freq_mhz:'420.11250',cc:1,tag:'R'}];
  const before=structuredClone(n),rows=CP.channelRows(n),r=CP.assemble({networks:[n]},[{key:n.key,channelEdits:[{id:rows[1].id,enabled:true,channel:7}]}]);
  assert.equal(r.ready,true,r.errors.join(' '));const net=r.trunk_networks[0],entry=net.entries.find(e=>e.carrier_lcn===7);
  assert.equal(net.numbering,'LCN');assert.equal(net.native_numbering,'LSN');assert.equal(entry.channel,7);
  assert.deepEqual(entry.native_channels.map(n=>[n.lsn,n.timeslot,n.carrier_lcn,n.role]),[[4,2,2,'rest'],[3,1,2,'traffic']]);
  assert.deepEqual(entry.fallback_slots,[1,2]);assert.equal(entry.source.channel,2);assert.equal(entry.native_channels.length,2);
  assert.deepEqual(n,before);
 }
});

test('TETRA cannot be converted to DMR by manual channel data',()=>{
  const n={...network(),key:'TETRA:222-24',model:'TETRA',protocol:'TETRA',mcc:222,mnc:24,verified_topology:false};
  const support=CP.targetSupport(n);
  assert.equal(support.supported,false);assert.equal(support.tier3,false);
  const result=run(n,{allowProvisional:true,weakIdentifiers:true});
  assert.equal(result.ready,false);assert.ok(result.errors.some(e=>e.includes('TETRA')));
});
