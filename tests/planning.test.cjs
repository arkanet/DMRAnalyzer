/* All network identities, radio IDs and frequencies below are synthetic. */
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path'),{pathToFileURL}=require('node:url');
require('../dmranalyzer/web/codeplug.js');require('../dmranalyzer/web/merge-runtime.js');
const CP=globalThis.DMRCodeplug,Merge=globalThis.DMRMerge;
let RF,Q,Image;
before(async()=>{const root=process.env.RADIOFOUNDRY_ROOT||path.resolve(__dirname,'../.compat/radiofoundry');
 RF=await import(pathToFileURL(path.join(root,'site/static/js/codeplug/model.js')));
 Q=await import(pathToFileURL(path.join(root,'site/static/js/codeplug/qdmr.js')));
 Image=(await import(pathToFileURL(path.join(root,'site/static/js/codeplug/image.js')))).CodeplugImage;
});
function fixture(count=12,siteCount=2){
 const sites=[],traffic=[];
 for(let site=1;site<=siteCount;site++){
  const first=Math.floor((site-1)*count/siteCount)+1,last=Math.floor(site*count/siteCount);
  sites.push({site,received:true,control_received:true,tag:'R',channel_status:'announced',channel:first,freq_hz:420000000+(first-1)*12500,cc:1,access:[{par:3}],aloha_fids:{0:4}});
  for(let ch=first+1;ch<=last;ch++)traffic.push({site,channel:ch,freq_mhz:((420000000+(ch-1)*12500)/1e6).toFixed(5),cc:1,tag:'R',channel_status:'announced'});
 }
 return {key:'SMALL:9',model:'SMALL',network_id:9,protocol:'TIER_III',verified_topology:true,brand:'Synthetic',sites,
  frequency_plan:{first_lcn:1,base_hz:420000000,step_hz:12500,origin:'inferred',confidence:'candidate'},
  traffic_channels:traffic,talkgroups:[{id:40,sites:sites.map(s=>s.site),export_default:true}],contacts:[]};
}
function run(n=fixture(),choice={},options={allowProvisional:true}){return CP.assemble({networks:[n]},[{key:n.key,...choice}],options);}
function resolve(system,lcn){
 const e=system.entries.find(e=>e.chan===lcn);if(e)return {rx:parseFloat(e.rxHz)*1e6,tx:parseFloat(e.txHz)*1e6,cc:e.cc};
 const f=system.settings,steps=[5000,6250,10000,12500,15000,20000,25000,30000];
 const tx=parseFloat(f.planBaseHz)*1e6+(lcn-f.planFirstLcn)*steps[f.planSep],split=parseFloat(f.planSplitHz)*1e6;
 return {rx:f.planTxLow?tx+split:tx-split,tx,cc:system.entries.find(e=>e.control).cc};
}
async function model(yaml){const m=RF.empty();Q.importQdmr(m,yaml);return m;}
const baseYaml=()=>CP.yaml({version:'0.15.1',settings:{},radioIDs:[],contacts:[],groupLists:[],
 channels:[{fm:{id:'base',name:'Base FM',rxFrequency:'145.5 MHz',txFrequency:'145.5 MHz',rxOnly:false}}],
 zones:[{id:'base_zone',name:'Base',A:['base'],B:[]}],radioFoundry:{systems:[]}});

test('fixed plan covers twelve selected LCNs without consuming twelve table entries',()=>{
 const n=fixture(),before=structuredClone(n),r=run(n,{systemStrategy:'auto'});assert.equal(r.ready,true,r.errors.join('\n'));
 const sys=r.document.radioFoundry.systems[0],a=r.audit[0];assert.equal(a.system_strategy,'plan');
 assert.equal(sys.entries.length,2);assert.equal(a.entries.length,12);assert.equal(a.profiles[0].covered.length,10);
 assert.equal(sys.settings.planBaseHz,'420.00000 MHz');assert.equal(sys.settings.planSep,3);assert.equal(sys.settings.planSplitHz,'0.00000 MHz');
 for(let ch=1;ch<=12;ch++)assert.deepEqual(resolve(sys,ch),{rx:420000000+(ch-1)*12500,tx:420000000+(ch-1)*12500,cc:1});
 assert.ok(sys.entries.every(e=>e.control));assert.equal(sys.transmit,false);assert.deepEqual(n,before);
 assert.match(CP.instructions(r),/Base \*\*TX\*\*/);assert.match(CP.instructions(r),/Non aggiungerli di nuovo/);
});
test('nonzero split and exception CC survive native storage as frequencies rather than numeric MHz',async()=>{
 const n=fixture();n.traffic_channels.at(-1).cc=4;
 const edits=CP.channelRows(n).map(e=>({id:e.id,enabled:true,txHz:e.rxHz-10000000}));
 const r=run(n,{systemStrategy:'plan',channelEdits:edits});assert.equal(r.ready,true,r.errors.join('\n'));
 const m=await model(r.yaml),decoded=RF.decode(RF.encode(m)),s=decoded.systems[0];
 assert.equal(s.fields.planBaseHz,410000000);assert.equal(s.fields.planSplitHz,10000000);assert.equal(s.fields.planTxLow,true);
 assert.equal(s.entries.find(e=>e.chan===12).cc,4);assert.equal(s.entries.find(e=>e.chan===12).txHz,410137500);
});
test('CC and TX exceptions remain explicit and no selected mapping is lost',()=>{
 const n=fixture();n.traffic_channels.at(-1).cc=4;
 const e=CP.channelRows(n).find(e=>e.channel===2),r=run(n,{systemStrategy:'plan',channelEdits:[{id:e.id,enabled:true,txHz:410012500}]});
 assert.equal(r.ready,true,r.errors.join('\n'));const s=r.document.radioFoundry.systems[0];
 assert.equal(s.entries.length,4);assert.equal(s.entries.find(e=>e.chan===12).cc,4);
 assert.equal(s.entries.find(e=>e.chan===2).txHz,'410.01250 MHz');assert.equal(r.audit[0].profiles[0].covered.length,8);
});
test('MS transmit plan base and signed duplex split round trip correctly',()=>{
 for(const delta of [-10000000,10000000]){
  const n=fixture(),edits=CP.channelRows(n).map(e=>({id:e.id,enabled:true,txHz:e.rxHz+delta}));
  const r=run(n,{systemStrategy:'plan',channelEdits:edits});assert.equal(r.ready,true,r.errors.join('\n'));
  const s=r.document.radioFoundry.systems[0];assert.equal(parseFloat(s.settings.planBaseHz)*1e6,420000000+delta);assert.equal(s.settings.planTxLow,delta<0);
  for(let ch=1;ch<=12;ch++)assert.deepEqual(resolve(s,ch),{rx:420000000+(ch-1)*12500,tx:420000000+(ch-1)*12500+delta,cc:1});
 }
});
test('open whitelist requires a separate explicit choice and is encoded as an empty list',()=>{
 const n=fixture(12,1),original=n.sites[0];
 // Nine received site identities sharing the same RF reference.
 n.sites=Array.from({length:9},(_,i)=>({...original,site:i+1}));
 const closed=run(n,{systemStrategy:'plan'});assert.equal(closed.ready,false);assert.ok(closed.errors.some(e=>/whitelist/.test(e)));
 const open=run(n,{systemStrategy:'plan',sitePolicy:'any'});assert.equal(open.ready,true,open.errors.join('\n'));
 assert.deepEqual(open.document.radioFoundry.systems[0].settings.sites,[]);assert.ok(open.warnings.some(w=>/Whitelist aperta/.test(w)));
});
test('plan cannot silently extrapolate without acceptance or an acquired/manual source',()=>{
 const n=fixture();assert.equal(run(n,{systemStrategy:'plan'},{allowProvisional:false}).ready,false);
 n.frequency_plan=null;assert.equal(run(n,{systemStrategy:'plan'}).ready,false);
 const split=run(n,{systemStrategy:'auto'});assert.equal(split.ready,true,split.errors.join('\n'));assert.equal(split.audit[0].system_strategy,'split');
 const manual=run(n,{systemStrategy:'plan',interpolation:{first_lcn:1,base_hz:420000000,step_hz:12500}});assert.equal(manual.ready,true);
 for(const bad of [{step_hz:6251},{first_lcn:0},{base_hz:420000001}])assert.equal(run(n,{systemStrategy:'plan',interpolation:{first_lcn:1,base_hz:420000000,step_hz:12500,...bad}}).ready,false);
});
test('different received control CCs prevent formula-only traffic from inheriting the wrong code',()=>{
 const n=fixture();n.sites[1].cc=7;
 assert.equal(run(n,{systemStrategy:'plan'}).ready,false);
 const r=run(n,{systemStrategy:'auto'});assert.equal(r.ready,true,r.errors.join('\n'));assert.equal(r.audit[0].system_strategy,'split');
 assert.ok(r.document.radioFoundry.systems.every(s=>!s.settings.planBaseHz));
});
test('split profiles preserve one NET, all mappings, one zone and shared TG/TGL references',()=>{
 const r=run(fixture(),{systemStrategy:'split'});assert.equal(r.ready,true,r.errors.join('\n'));
 const d=r.document,systems=d.radioFoundry.systems;assert.equal(systems.length,2);assert.ok(systems.every(s=>s.settings.net===9&&s.settings.model===1));
 assert.equal(d.zones.length,1);assert.equal(d.contacts.length,1);assert.equal(d.groupLists.length,1);
 assert.equal(new Set(d.channels.filter(c=>c.dmr.groupList).map(c=>c.dmr.groupList)).size,1);
 assert.deepEqual([...new Set(systems.flatMap(s=>s.entries.map(e=>e.chan)))].sort((a,b)=>a-b),Array.from({length:12},(_,i)=>i+1));
 assert.ok(systems.every(s=>s.entries.length<=8&&s.entries.some(e=>e.control)&&s.settings.sites.length<=8));
 assert.equal(r.merge_options.allowSystemPartitions,true);assert.match(CP.instructions(r),/Passaggio manuale/);
});
test('a single oversized site repeats its real controls across payload partitions',()=>{
 const r=run(fixture(14,1),{systemStrategy:'split'});assert.equal(r.ready,true,r.errors.join('\n'));
 assert.equal(r.document.radioFoundry.systems.length,2);
 assert.ok(r.document.radioFoundry.systems.every(s=>s.entries.some(e=>e.control&&e.chan===1)));
 assert.equal(new Set(r.document.radioFoundry.systems.flatMap(s=>s.entries.map(e=>e.chan))).size,14);
});
test('a shared borrowed control does not copy an oversized source-site whitelist',()=>{
 for(const sourceCount of [8,16]){
  const n=fixture(2,1),controller=n.sites[0],trafficSite=sourceCount+1;
  n.sites=Array.from({length:sourceCount},(_,i)=>({...controller,site:i+1}));
  n.sites.push({...controller,site:trafficSite,control_received:false,channel:null,freq_hz:null});
  n.traffic_channels=[{site:trafficSite,channel:2,freq_mhz:'420.01250',cc:1,tag:'R',channel_status:'announced'}];
  const before=structuredClone(n),r=run(n,{systemStrategy:'split',channelEdits:[{id:'master:'+trafficSite,enabled:false}]});
  assert.equal(r.ready,true,r.errors.join('\n'));
  const profiles=r.audit[0].profiles,borrower=profiles.find(p=>p.entries.some(e=>e.channel===2));
  assert.ok(profiles.every(p=>p.sites.length<=8));assert.deepEqual([...borrower.sites].sort((a,b)=>a-b),[sourceCount>8?9:1,trafficSite]);
  assert.equal(borrower.entries.find(e=>e.control).sites.length,1);
  assert.deepEqual([...new Set(profiles.flatMap(p=>p.sites))].sort((a,b)=>a-b),Array.from({length:trafficSite},(_,i)=>i+1));
  assert.deepEqual(n,before);
 }
});
test('too many generated systems fail instead of truncating or exceeding executable slots',()=>{
 const r=run(fixture(66,1),{systemStrategy:'split'});assert.equal(r.ready,false);assert.equal(r.yaml,null);
 assert.ok(r.errors.some(e=>/8 sistemi/.test(e)));
});
test('compact plan and equivalent profiles survive the official native BIN codec and merge',async()=>{
 const base=Merge.loadBase('base.bin',RF.encode(await model(baseYaml())).bytes);
 for(const strategy of ['plan','split']){
  const r=run(fixture(),{systemStrategy:strategy});assert.equal(r.ready,true,r.errors.join('\n'));
  if(strategy==='split')assert.throws(()=>Merge.merge(base,r.yaml),/profili equivalenti/);
  const merged=Merge.merge(base,r.yaml,r.merge_options),decoded=RF.decode(Image.from(merged.bytes));
  assert.equal(merged.audit.base_records_preserved,true);assert.equal(RF.validate(decoded).filter(p=>p.level==='error').length,0);
  assert.equal(decoded.systems.length,strategy==='split'?2:1);assert.equal(decoded.rxLists.length,1);
  assert.equal(decoded.channels.filter(c=>c.kind).every(c=>decoded.systems.includes(c.system)),true);
  if(strategy==='plan'){assert.equal(decoded.systems[0].fields.planBaseHz,420000000);assert.equal(decoded.systems[0].fields.planSep,3);assert.equal(decoded.systems[0].entries.length,2);}
  else assert.equal(merged.audit.system_partitions[0].selection,'manual');
  const yamlBase=Merge.loadBase('base.yaml',new TextEncoder().encode(baseYaml()));
  const yaml=Merge.merge(yamlBase,r.yaml,r.merge_options);assert.equal((await model(yaml.text)).systems.length,decoded.systems.length);
  // An existing base identity is protected even when partitions are authorised.
  const occupied=Merge.loadBase('occupied.bin',merged.bytes);
  assert.throws(()=>Merge.merge(occupied,r.yaml,{allowSystemPartitions:true}),/Sistema già presente nella base/);
 }
});

test('full editor table keeps every LCN in one system and reports the separate runtime table',()=>{
 const n=fixture(),before=structuredClone(n),r=run(n,{systemStrategy:'full'});
 assert.equal(r.ready,true,r.errors.join('\n'));assert.equal(r.runtime_table_complete,false);
 assert.equal(r.document.radioFoundry.systems.length,1);const s=r.document.radioFoundry.systems[0],p=r.audit[0].profiles[0];
 assert.equal(s.entries.length,12);assert.equal(p.covered.length,0);assert.equal(r.merge_options.allowSystemPartitions,false);
 assert.deepEqual(p.runtime_table.loaded_lcns,[1,7,2,3,4,5,6,8]);assert.deepEqual(p.runtime_table.stored_only_lcns,[9,10,11,12]);
 assert.equal(s.settings.planBaseHz,'420.00000 MHz');assert.ok(s.entries.every(e=>parseFloat(e.txHz)>0));
 assert.match(CP.instructions(r),/Tabella completa per il formato editor/);assert.match(CP.instructions(r),/Non imparare/);
 assert.deepEqual(n,before);
});
test('full tables survive native BIN and YAML merges without truncating entries or base records',async()=>{
 const r=run(fixture(),{systemStrategy:'full'});
 for(const format of ['bin','yaml']){
  const base=Merge.loadBase('base.'+format,format==='bin'?RF.encode(await model(baseYaml())).bytes:new TextEncoder().encode(baseYaml()));
  const merged=Merge.merge(base,r.yaml),m=format==='bin'?RF.decode(Image.from(merged.bytes)):await model(merged.text);
  if(format==='bin')assert.equal(merged.audit.base_records_preserved,true);assert.equal(m.channels[0].name,'Base FM');assert.equal(m.systems.length,1);assert.equal(m.systems[0].entries.length,12);
  assert.equal(m.systems[0].fields.planBaseHz,420000000);assert.equal(merged.audit.runtime_table_complete,false);
  assert.deepEqual(merged.audit.runtime_tables[0].stored_only_lcns,[9,10,11,12]);
  assert.ok(merged.audit.warnings.some(w=>/12 LCN conservati/.test(w)));assert.equal(RF.validate(m).filter(p=>p.level==='error').length,0);
  const occupied=Merge.loadBase('occupied.'+format,format==='bin'?merged.bytes:new TextEncoder().encode(merged.text));
  const next=Merge.merge(occupied,baseYaml());const after=format==='bin'?RF.decode(Image.from(next.bytes)):await model(next.text);
  assert.deepEqual(after.systems[0].entries,m.systems[0].entries);assert.equal(next.audit.runtime_tables[0].source,'base');assert.equal(next.audit.runtime_table_complete,false);
 }
});
test('256 stored entries is a global format capacity, independent of eight runtime entries',async()=>{
 const exact=run(fixture(256,1),{systemStrategy:'full'});assert.equal(exact.ready,true,exact.errors.join('\n'));
 const base=Merge.loadBase('empty.yaml',new TextEncoder().encode(baseYaml()));
 // The 256 key slots share a 4-KiB settings area: the byte budget can bind first.
 assert.throws(()=>Merge.verifyAddition(exact.yaml),/settings_area_full/);
 assert.throws(()=>Merge.merge(base,exact.yaml),/settings_area_full/);
 const spacious=run(fixture(128,1),{systemStrategy:'full'});Merge.verifyAddition(spacious.yaml);
 const merged=Merge.merge(base,spacious.yaml);assert.equal((await model(merged.text)).systems[0].entries.length,128);
 const native=RF.decode(RF.encode(await model(merged.text)));assert.equal(native.systems[0].entries.length,128);
 const overflow=run(fixture(257,1),{systemStrategy:'full'});assert.equal(overflow.ready,false);assert.equal(overflow.yaml,null);assert.match(overflow.errors.join(' '),/256 voci/);
 const second=fixture(130,1);second.key='SMALL:10';second.network_id=10;
 const two=CP.assemble({networks:[fixture(130,1),second]},[{key:'SMALL:9',systemStrategy:'full'},{key:'SMALL:10',systemStrategy:'full'}],{allowProvisional:true});
 assert.equal(two.ready,false);assert.match(two.errors.join(' '),/256 voci/);
 const first=run(fixture(140,1),{systemStrategy:'full'}),addition=run(second,{systemStrategy:'full'});
 const occupied=Merge.loadBase('occupied.bin',RF.encode(await model(first.yaml)).bytes);
 assert.throws(()=>Merge.merge(occupied,addition.yaml),/fusione supera le 256/);
 const bad=structuredClone(exact.document);bad.radioFoundry.systems[0].entries.push({...bad.radioFoundry.systems[0].entries[0],chan:257});
 assert.throws(()=>Merge.loadBase('overflow.yaml',new TextEncoder().encode(CP.yaml(bad))),/256 voci/);
});
test('full table keeps additional controls while retaining site, CC and TX validation',()=>{
 const manyControls=run(fixture(12,5),{systemStrategy:'full'});assert.equal(manyControls.ready,true);assert.equal(manyControls.runtime_controls_complete,false);assert.equal(manyControls.document.radioFoundry.systems[0].entries.filter(e=>e.control).length,5);
 const n=fixture(12,1),first=n.sites[0];n.sites=Array.from({length:9},(_,i)=>({...first,site:i+1}));
 assert.equal(run(n,{systemStrategy:'full'}).ready,false);assert.equal(run(n,{systemStrategy:'full',sitePolicy:'any'}).ready,true);
 for(const edit of [{txHz:null},{colorCode:16}])assert.equal(run(fixture(),{systemStrategy:'full',channelEdits:[{id:'master:1',enabled:true,...edit}]}).ready,false);
 const explicit=run(fixture(),{systemStrategy:'explicit'});assert.equal(explicit.ready,false);assert.match(explicit.errors.join(' '),/firmware corrente carica 8/);
});
test('call preferences and every fixed-plan field are explicit and survive the official codec',async()=>{
 for(const enabled of [true,false]){
  const calls={allCalls:enabled,emergencyAny:enabled,followAll:enabled,privateCalls:enabled};
  const n=fixture(),r=run(n,{systemStrategy:'plan',calls,planNoLearn:enabled});assert.equal(r.ready,true,r.errors.join('\n'));
  const s=r.document.radioFoundry.systems[0].settings,m=RF.decode(RF.encode(await model(r.yaml))).systems[0].fields;
  for(const key of Object.keys(calls)){assert.equal(s[key],enabled);assert.equal(m[key],enabled);}
  for(const key of ['planBaseHz','planFirstLcn','planSep','planSplitHz','planTxLow','planNoLearn'])assert.ok(Object.hasOwn(s,key));
  assert.equal(m.planNoLearn,enabled);assert.equal(m.planFirstLcn,1);assert.equal(m.planSep,3);
  assert.equal(r.document.contacts.length,1);assert.equal(r.document.contacts[0].dmr.number,40);
  assert.match(CP.instructions(r),/emergenze/);assert.deepEqual(n.talkgroups.map(t=>t.id),[40]);
 }
 const empty=fixture(4,1);empty.talkgroups=[];
 assert.equal(run(empty,{calls:{followAll:true}},{monitor:false,allowProvisional:true}).ready,true);
 assert.equal(run(empty,{calls:{followAll:false}},{monitor:true,allowProvisional:true}).ready,false);
 const noPlan=fixture(4,1);noPlan.frequency_plan=null;
 const r=run(noPlan,{systemStrategy:'full'});assert.equal(r.ready,true);const s=r.document.radioFoundry.systems[0].settings;
 assert.deepEqual([s.planBaseHz,s.planFirstLcn,s.planSep,s.planSplitHz,s.planTxLow,s.planNoLearn],[0,0,0,0,false,false]);
 assert.equal(s.allCalls,true);assert.equal(s.emergencyAny,true);assert.equal(s.privateCalls,true);assert.equal(s.followAll,true);
 assert.match(CP.instructions(r),/Piano fisso \*\*assente/);
 assert.equal(run(noPlan,{systemStrategy:'full',planNoLearn:true}).ready,false);
 for(const calls of [null,[],{allCalls:'true'},{unexpected:true}])assert.equal(run(fixture(),{calls}).ready,false);
 assert.equal(run(fixture(),{planNoLearn:'true'}).ready,false);
});

test('more than four control flags survive native BIN/YAML without forced partitions',async()=>{
 for(const count of [5,8,12]){
  const n=fixture(count,count),r=run(n,{sitePolicy:'any'});assert.equal(r.ready,true,r.errors.join('\n'));
  assert.equal(r.audit[0].system_strategy,'full');assert.equal(r.document.radioFoundry.systems.length,1);
  assert.equal(r.runtime_controls_complete,false);assert.equal(r.runtime_compatible,false);
  const p=r.audit[0].profiles[0];assert.equal(p.runtime_table.loaded_control_lcns.length,4);
  assert.equal(p.runtime_table.stored_only_control_lcns.length,count-4);assert.match(CP.instructions(r),/Controlli salvati oltre/);
  const immutable=JSON.stringify(r);CP.instructions(r);assert.equal(JSON.stringify(r),immutable);
  Merge.verifyAddition(r.yaml);
  if(count<=8){const planned=run(n,{sitePolicy:'any',systemStrategy:'plan'});assert.equal(planned.ready,true,planned.errors.join(' '));assert.equal(planned.document.radioFoundry.systems[0].entries.filter(e=>e.control).length,count);}
  for(const format of ['bin','yaml']){
   const base=Merge.loadBase('base.'+format,format==='bin'?RF.encode(await model(baseYaml())).bytes:new TextEncoder().encode(baseYaml()));
   const merged=Merge.merge(base,r.yaml),m=format==='bin'?RF.decode(Image.from(merged.bytes)):await model(merged.text);
   assert.equal(m.systems.length,1);assert.equal(m.systems[0].entries.filter(e=>e.control).length,count);
   assert.equal(merged.audit.runtime_controls_complete,false);assert.equal(merged.audit.runtime_compatible,false);
   assert.equal(merged.audit.runtime_tables[0].stored_only_control_lcns.length,count-4);
   assert.ok(RF.validate(m).some(p=>p.code==='t3_ctrl_extra'&&p.level==='warning'));
  }
 }
});
