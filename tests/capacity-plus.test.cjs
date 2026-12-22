const {test}=require('node:test');const assert=require('node:assert/strict');
require('../dmranalyzer/web/codeplug.js');require('../dmranalyzer/web/merge-runtime.js');
const C=globalThis.DMRCodeplug,M=globalThis.DMRMerge;
function network(){return {key:'CAPACITY_PLUS:TEST',model:'CAPACITY_PLUS',protocol:'CAPACITY_PLUS',sites:[{site:2,received:true,tag:'R',channel:1,freq_hz:420500000,cc:4}],traffic_channels:[{site:2,channel:2,freq_mhz:'420.52500',tag:'R',cc:7,lsn:3,timeslot:1}],talkgroups:[{id:40,sites:[2]},{id:88,sites:[2]}],contacts:[]};}
const run=(p=network(),choice={},opts={})=>C.assemble({networks:[p]},[{key:p.key,motorolaMode:'experimental',...choice}],opts);
test('Capacity Plus protocol is preserved; native export is opt-in and RX-only',()=>{
 const p=network(),before=structuredClone(p);const fallback=C.assemble({networks:[p]},[{key:p.key}],{});assert.equal(fallback.document.radioFoundry.systems.length,0);
 const r=run(p);assert.equal(r.ready,true,r.errors.join());assert.deepEqual(p,before);
 const s=r.document.radioFoundry.systems[0];assert.equal(s.settings.capPlus,true);assert.equal(s.settings.capPlusTx,false);assert.equal(s.settings.dialGroups,false);
 assert.equal(s.settings.noRoaming,true);assert.equal(s.settings.registerTalkgroups,false);assert.equal(s.transmit,false);assert.equal(s.authenticates,false);assert.equal(s.ownId,0);
 assert.deepEqual(s.entries.map(e=>[e.chan,e.cc]),[[1,4],[2,7]]);assert.equal(r.document.channels.length,1);
 assert.ok(r.document.channels.every(c=>c.dmr.rxOnly&&!c.dmr.radioFoundry.transmit));assert.equal(r.trunk_networks[0].target.export_mode,'capacity_plus_native');
 assert.equal(r.trunk_networks[0].network_id,null);assert.equal(r.audit[0].storage_identity.source,'inactive_storage_placeholder_not_observed_net');
 M.verifyAddition(r.yaml);
});
test('multi-site, missing/LSN channel, duplicate plans and absent search seed are rejected',()=>{
 for(const channel of [null,9,16]){const p=network();p.sites[0].channel=channel;assert.equal(run(p).ready,false);}
 let p=network();p.sites.push({...p.sites[0],site:3,freq_hz:430500000});assert.equal(run(p).ready,false);
 p=network();p.traffic_channels[0].channel=1;assert.equal(run(p).ready,false);
 p=network();p.traffic_channels[0].freq_mhz='420.50000';assert.equal(run(p).ready,false);
 assert.equal(run(network(),{channelEdits:[{id:'master:2',enabled:true,control:false}]}).ready,false);
});
test('TG 1–255 only; All Call/unsupported contacts remain inventoried and are reported',()=>{
 const p=network();p.talkgroups.push({id:9999,sites:[2]},{id:0xffffff,sites:[2]});p.contacts=[{id:1234,sites:[2]}];
 const r=run(p,{}, {privateContacts:true});assert.equal(r.ready,true);
 assert.ok(r.document.contacts.every(c=>c.dmr.type==='GroupCall'&&c.dmr.number<=255));assert.equal(r.audit[0].identifiers.excluded.filter(x=>x.reason.includes('1–255')).length,2);
 assert.ok(r.warnings.some(w=>w.includes('privati esclusi')));assert.equal(p.talkgroups.length,4);
 const filtered=run(network(),{}, {monitor:false});assert.equal(filtered.ready,true);assert.equal(filtered.document.groupLists.length,1);assert.ok(filtered.document.channels[0].dmr.groupList);
});
test('manual LCN/CC edits and explicit provisional acceptance retain original evidence',()=>{
 const p=network();p.sites[0].channel=null;const edits=[{id:'master:2',enabled:true,channel:3,colorCode:0}];
 assert.equal(run(p,{channelEdits:edits}).ready,false);
 const r=run(p,{channelEdits:edits},{allowProvisional:true});assert.equal(r.ready,true,r.errors.join());assert.equal(r.document.radioFoundry.systems[0].entries[0].chan,3);assert.equal(r.document.radioFoundry.systems[0].entries[0].cc,0);
 assert.equal(p.sites[0].channel,null);p.traffic_channels[0].tag='P';assert.equal(run(p,{channelEdits:edits}).ready,false);
 assert.equal(run(p,{channelEdits:edits},{allowProvisional:true}).ready,true);
});
test('merging different single-site Capacity Plus maps does not confuse placeholder NET identities',()=>{
 const a=run(),blank=M.nativeSettings().bytes,one=M.merge(M.loadBase('base.bin',blank),a.yaml);
 const p=network();p.key='CAPACITY_PLUS:OTHER';p.sites[0].freq_hz=430500000;p.traffic_channels[0].freq_mhz='430.52500';
 const b=run(p),two=M.merge(M.loadBase('one.bin',one.bytes),b.yaml);assert.equal(two.audit.after.systems,2);assert.equal(two.audit.base_records_preserved,true);
 assert.throws(()=>M.merge(M.loadBase('one.bin',one.bytes),a.yaml),/già presente/);
});
