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

test('one logical network, RX-only at both system and channel levels',()=>{
  const r=run(network(),{privateContacts:true});assert.equal(r.ready,true,r.errors.join('\n'));
  assert.equal(r.document.radioFoundry.systems.length,1);
  const s=r.document.radioFoundry.systems[0];assert.equal(s.transmit,false);assert.equal(s.ownId,0);assert.equal(s.authenticates,false);
  assert.equal(s.settings.noRoaming,false);assert.equal(s.settings.registerTalkgroups,false);assert.equal(s.settings.ipGateway,false);
  assert.deepEqual(s.settings.sites,[1,2]);assert.equal(s.entries.length,2);assert.ok(s.entries.every(e=>e.txHz===0));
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
test('conflicting LCNs, too many controls and too many table entries are blocked',()=>{
  const a=network();a.sites[1].channel=a.sites[0].channel;assert.equal(run(a).ready,false);
  const b=network();b.sites=Array.from({length:5},(_,i)=>({...b.sites[0],site:i+1,channel:10+i,freq_hz:420100000+i*12500}));assert.equal(run(b).ready,false);
  const c=network();c.traffic_channels=Array.from({length:7},(_,i)=>({site:1,channel:100+i,freq_mhz:(421+i*.0125).toFixed(5)}));assert.equal(run(c,{allowProvisional:true}).ready,false);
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
