/* All data, IDs and the credential vector below are synthetic test fixtures. */
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
require('../dmranalyzer/web/codeplug.js');
require('../dmranalyzer/web/merge-runtime.js');
const Merge=globalThis.DMRMerge,CP=globalThis.DMRCodeplug;
let RF,Y;
before(async()=>{
  const root=process.env.RADIOFOUNDRY_ROOT||path.resolve(__dirname,'../.compat/radiofoundry');
  RF=await import(pathToFileURL(path.join(root,'site/static/js/codeplug/model.js')));
  Y=await import(pathToFileURL(path.join(root,'site/static/js/codeplug/yaml.js')));
});
async function model(text){
  const root=process.env.RADIOFOUNDRY_ROOT||path.resolve(__dirname,'../.compat/radiofoundry');
  const q=await import(pathToFileURL(path.join(root,'site/static/js/codeplug/qdmr.js')));
  const m=RF.empty();q.importQdmr(m,text);return m;
}
function document(){return {
  version:'0.15.1',settings:{defaultID:'own1',boot:{message1:'SYNTHETIC'}},radioIDs:[{dmr:{id:'own1',name:'TEST',number:12345}}],
  contacts:[{dmr:{id:'cont1',name:'Base TG',type:'GroupCall',number:40}},{dtmf:{id:'dtmf1',name:'Base DTMF',number:'123#'}}],
  groupLists:[{id:'grp1',name:'Base List',contacts:['cont1']}],
  channels:[{fm:{id:'ch1',name:'Base FM',rxFrequency:'145.5 MHz',txFrequency:'145.5 MHz',rxOnly:false,aprs:'aprs1'}},
            {dmr:{id:'ch2',name:'Base DMR',rxFrequency:'420.5 MHz',txFrequency:'410.5 MHz',rxOnly:false,timeSlot:'TS1',colorCode:4,contact:'cont1',groupList:'grp1'}}],
  zones:[{id:'zone1',name:'Base',A:['ch1','ch2'],B:[]}],
  positioning:[{aprs:{id:'aprs1',name:'APRS',source:'N0CALL-7',path:['WIDE1-1'],icon:'Car',message:'Synthetic',revert:'ch1'}}],
  radioFoundry:{systems:[]}
};}
function addition(){return CP.yaml({version:'0.15.1',settings:{},radioIDs:[],
 contacts:[{dmr:{id:'cont1',name:'Base TG',type:'GroupCall',number:40}}],groupLists:[{id:'grp1',name:'Base List',contacts:['cont1']}],
 channels:[{dmr:{id:'ch1',name:'Base DMR',rxFrequency:'422.75 MHz',txFrequency:'422.75 MHz',rxOnly:true,colorCode:14,timeSlot:'TS2',contact:'cont1',groupList:'grp1'}}],
 zones:[{id:'zone1',name:'Base',A:['ch1'],B:[]}],radioFoundry:{systems:[]}});}
function t3(net){return {id:'sys'+net,type:'T3',name:'Test NET '+net,transmit:false,ownId:0,authenticates:false,settings:{model:2,net,category:'a',colorCode:1,sites:[1]},entries:[{control:true,chan:100,rxHz:'450.125 MHz',txHz:'450.125 MHz',cc:1}]};}

test('native ZIP opens with the actual RadioFoundry file reader and retains the merged BIN',async()=>{
 const root=process.env.RADIOFOUNDRY_ROOT||path.resolve(__dirname,'../.compat/radiofoundry');
 const {openFile}=await import(pathToFileURL(path.join(root,'site/static/js/editor/files.js')));
 const {openBundle}=await import(pathToFileURL(path.join(root,'site/static/js/flasher/backup.js')));
 const base=Merge.loadBase('synthetic.bin',RF.encode(await model(CP.yaml(document()))).bytes);
 const extra=Y.parse(addition());extra.radioFoundry.systems=[t3(6)];
 extra.radioFoundry.systems[0].name='Nome rilevato';
 extra.radioFoundry.systems[0].entries.push({control:false,chan:101,rxHz:'450.13750 MHz',txHz:'440.13750 MHz',cc:0});
 extra.channels[0].dmr.radioFoundry={mode:'T3',system:'sys6',transmit:false};
 const merged=Merge.merge(base,CP.yaml(extra));assert.equal(merged.audit.base_records_preserved,true);
 const zipped=await Merge.bundle(merged,{'Fusione.json':JSON.stringify(merged.audit)}),opened=await openFile('merged.zip',zipped);
 assert.equal(opened.kind,'image');const decoded=RF.decode(opened.image);
 assert.equal(decoded.channels.length,3);assert.equal(decoded.systems[0].name,'Nome rilevato');
 assert.deepEqual(decoded.systems[0].entries.map(e=>[e.control,e.txHz,e.cc]),[[true,450125000,1],[false,440137500,0]]);
 assert.equal(decoded.channels[2].system,decoded.systems[0]);
 const native=await openBundle(zipped);assert.equal(native.meta.codeplug_only,true);assert.equal(native.meta.radio.board,null);
 assert.deepEqual(native.parts.get('spi-flash').data,merged.bytes);
});
test('unexecutable ninth Tier III system slot is rejected for both base formats',async()=>{
 const doc=document();doc.radioFoundry.systems=Array.from({length:8},(_,i)=>t3(i));
 const extra=Y.parse(addition());extra.radioFoundry.systems=[t3(8)];
 for(const format of ['yaml','bin']){
   const bytes=format==='yaml'?new TextEncoder().encode(CP.yaml(doc)):RF.encode(await model(CP.yaml(doc))).bytes;
   assert.throws(()=>Merge.merge(Merge.loadBase('base.'+format,bytes),CP.yaml(extra)),/primi 8 slot/);
 }
});
test('missing TX and non-global AllCall cannot silently become valid imported additions',()=>{
 const base=Merge.loadBase('base.yaml',new TextEncoder().encode(CP.yaml(document())));
 for(const txHz of [0,null,'0 MHz']){
   const extra=Y.parse(addition());extra.radioFoundry.systems=[t3(6)];extra.radioFoundry.systems[0].entries[0].txHz=txHz;
   assert.throws(()=>Merge.merge(base,CP.yaml(extra)),/TX positive/);
 }
 const extra=Y.parse(addition());extra.contacts[0].dmr={...extra.contacts[0].dmr,type:'AllCall',number:0xFFFFFD};
 assert.throws(()=>Merge.merge(base,CP.yaml(extra)),/AllCall RadioFoundry/);
});

test('YAML merge preserves globals, tags, unknown data and base records while remapping additions',async()=>{
 const doc=document();doc.settings.power=new Y.Tag('!default','');doc.extraMetadata={keep:'opaque',id:'dmra_add_1'};
 const source=Y.stringify(doc),base=Merge.loadBase('base.yaml',new TextEncoder().encode(source));
 const result=Merge.merge(base,addition()),out=Y.parse(result.text);
 assert.equal(result.format,'yaml');assert.deepEqual(out.settings,doc.settings);assert.deepEqual(out.radioIDs,doc.radioIDs);assert.deepEqual(out.extraMetadata,doc.extraMetadata);
 assert.deepEqual(out.channels.slice(0,2),doc.channels);assert.deepEqual(out.positioning,doc.positioning);
 assert.notEqual(out.channels[2].dmr.id,'ch1');assert.notEqual(out.channels[2].dmr.id,'dmra_add_1');
 assert.equal(out.channels[2].dmr.contact,out.contacts[2].dmr.id);assert.equal(out.groupLists[1].contacts[0],out.contacts[2].dmr.id);
 assert.equal(out.zones[1].A[0],out.channels[2].dmr.id);assert.equal(out.channels[2].dmr.groupList,out.groupLists[1].id);
 const m=await model(result.text);assert.equal(m.contacts.filter(c=>c.id===40).length,2);assert.equal(m.channels[2].contact,m.contacts[1]);
 assert.deepEqual(out.zones[0],doc.zones[0]);assert.equal(base.text,source);assert.equal(Merge.merge(base,addition()).text,result.text);
 assert.ok(result.audit.renamed.length>=3);assert.equal(result.audit.before.channels,2);assert.equal(result.audit.after.channels,3);
});
test('BIN merge preserves settings, VFO, existing references, opaque bytes and trailing data',async()=>{
 const m=await model(CP.yaml(document()));m.vfo[0]={...m.channels[0],number:null};
 const encoded=RF.encode(m).bytes,bytes=new Uint8Array(encoded.length+16);bytes.set(encoded);bytes.set(new Uint8Array(16).fill(0x5A),encoded.length);bytes[0x11000]=0x42;
 const baseline=bytes.slice(),base=Merge.loadBase('base.bin',bytes),r=Merge.merge(base,addition());
 const root=process.env.RADIOFOUNDRY_ROOT||path.resolve(__dirname,'../.compat/radiofoundry');
 const {CodeplugImage}=await import(pathToFileURL(path.join(root,'site/static/js/codeplug/image.js')));
 const before=RF.decode(CodeplugImage.from(bytes)),after=RF.decode(CodeplugImage.from(r.bytes));
 assert.deepEqual(bytes,baseline);assert.equal(r.bytes[0x11000],0x42);assert.deepEqual(r.bytes.slice(-16),bytes.slice(-16));
 assert.deepEqual(after.general,before.general);assert.deepEqual(after.vfo,before.vfo);assert.equal(after.dtmfContacts.length,1);assert.deepEqual(after.aprs,before.aprs);
 assert.deepEqual(after.channels.slice(0,2),before.channels);assert.deepEqual(after.contacts[0],before.contacts[0]);
 assert.equal(after.channels[1].contact,after.contacts[0]);assert.equal(after.channels[2].contact,after.contacts[1]);
 assert.equal(after.channels[1].rxOnly,false);assert.equal(after.channels[2].rxOnly,true);
 assert.equal(after.zones[0].channels[1],after.channels[1]);assert.equal(after.zones[1].channels[0],after.channels[2]);
 assert.deepEqual(Merge.merge(base,addition()).bytes,r.bytes);assert.equal(r.audit.after.channels,3);
});
test('existing sparse record slots survive additions that fill their gaps',async()=>{
 const m=await model(CP.yaml(document()));m.channels[0].number=7;m.channels[1].number=20;m.contacts[0].number=12;m.rxLists[0].number=5;m.zones[0].slot=4;
 const result=Merge.merge(Merge.loadBase('sparse.bin',RF.encode(m).bytes),addition());
 assert.equal(result.audit.base_records_preserved,true);assert.equal(result.audit.after.channels,3);
});
test('native system credentials stay in BIN and never appear in the merge audit',async()=>{
 const doc=document();doc.radioFoundry.systems=[t3(5)];const m=await model(CP.yaml(doc));
 const syntheticKey='00112233445566778899AABBCCDDEEFF';m.systems[0].needsKey=true;m.systems[0].secret={key:syntheticKey,psn:1234};
 const bytes=RF.encode(m).bytes,base=Merge.loadBase('synthetic.bin',bytes),r=Merge.merge(base,addition());
 const root=process.env.RADIOFOUNDRY_ROOT||path.resolve(__dirname,'../.compat/radiofoundry');
 const {CodeplugImage}=await import(pathToFileURL(path.join(root,'site/static/js/codeplug/image.js')));
 const before=RF.decode(CodeplugImage.from(bytes)),after=RF.decode(CodeplugImage.from(r.bytes));
 assert.deepEqual(after.systems[0].secret,before.systems[0].secret);assert.equal(after.systems[0].needsKey,true);
 assert.ok(!JSON.stringify(r.audit).includes(syntheticKey));assert.ok(!JSON.stringify(r.audit).includes('1234'));
});
test('same system identity blocks merging instead of silently replacing the base',async()=>{
 const doc=document();doc.radioFoundry.systems=[t3(5)];
 const extra=Y.parse(addition());extra.radioFoundry.systems=[t3(5)];
 for(const format of ['yaml','bin']){
  const bytes=format==='yaml'?new TextEncoder().encode(CP.yaml(doc)):RF.encode(await model(CP.yaml(doc))).bytes;
  const base=Merge.loadBase('base.'+format,bytes);assert.throws(()=>Merge.merge(base,CP.yaml(extra)),/Sistema già presente/);
 }
});
test('different Tier III identities are appended and channels keep their correct system',async()=>{
 const doc=document();doc.radioFoundry.systems=[t3(5)];
 const extra=Y.parse(addition());extra.radioFoundry.systems=[t3(6)];extra.channels[0].dmr.radioFoundry={mode:'T3',system:'sys6',transmit:false};
 const result=Merge.merge(Merge.loadBase('base.yaml',new TextEncoder().encode(CP.yaml(doc))),CP.yaml(extra));
 const m=await model(result.text);assert.equal(m.systems.length,2);assert.equal(m.channels[2].system,m.systems[1]);assert.equal(m.systems[0].fields.net,5);assert.equal(m.systems[1].fields.net,6);
});
test('unresolved/duplicate references and malformed or foreign base files are rejected',()=>{
 const doc=document();doc.channels[1].dmr.contact='missing';assert.throws(()=>Merge.loadBase('bad.yaml',new TextEncoder().encode(CP.yaml(doc))),/Riferimento YAML/);
 const dup=document();dup.contacts[0].dmr.id='ch1';assert.throws(()=>Merge.loadBase('bad.yaml',new TextEncoder().encode(CP.yaml(dup))),/ID YAML duplicato/);
 assert.throws(()=>Merge.loadBase('empty.bin',new Uint8Array(10)),/troppo corta/);
 assert.throws(()=>Merge.loadBase('base.json',new Uint8Array([1])),/Scegli una base/);
 assert.throws(()=>Merge.loadBase('bad.yaml',new TextEncoder().encode('not: [valid')),/./);
 assert.throws(()=>Merge.loadBase('big.bin',new Uint8Array(32*1024*1024+1)),/32 MiB/);
});
test('aggregate channel and list limits are enforced before producing either output',async()=>{
 const doc=document();doc.channels=Array.from({length:1024},(_,i)=>({fm:{id:'ch'+i,name:'C'+i,rxFrequency:'145.5 MHz',txFrequency:'145.5 MHz',rxOnly:true}}));doc.zones=[];doc.positioning=[];
 for(const format of ['yaml','bin']){
  const bytes=format==='yaml'?new TextEncoder().encode(CP.yaml(doc)):RF.encode(await model(CP.yaml(doc))).bytes;
  assert.throws(()=>Merge.merge(Merge.loadBase('full.'+format,bytes),addition()),/too_many/);
 }
 const oversized=document();oversized.groupLists[0].contacts=Array(33).fill('cont1');
 assert.throws(()=>Merge.loadBase('list.yaml',new TextEncoder().encode(CP.yaml(oversized))),/32 membri/);
});

test('native dangling references and foreign binary layouts cannot be silently merged',async()=>{
 const m=await model(CP.yaml(document()));m.channels[1].contact=999;
 assert.throws(()=>Merge.loadBase('dangling.bin',RF.encode(m).bytes),/riferimenti pendenti/);
 assert.throws(()=>Merge.loadBase('foreign.bin',new Uint8Array(0x120000).fill(0x33)),/formato nativo|contiene errori|normalizzazione/);
});
