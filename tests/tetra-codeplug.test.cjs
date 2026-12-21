/* Synthetic codeplug records only. */
const {test,before}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
require('../dmranalyzer/web/merge-runtime.js');
require('../dmranalyzer/web/tetra-codeplug.js');
const T=globalThis.TetraCodeplug,M=globalThis.DMRMerge;
let K;
before(async()=>{K=await import(pathToFileURL(path.resolve(process.env.RADIOFOUNDRY_ROOT||'.compat/radiofoundry','site/static/js/codeplug/kv.js')));});
function data(count=2){return {networks:[{key:'TETRA:222-24',mcc:222,mnc:24,protocol:'TETRA',nodes:Array.from({length:count},(_,i)=>({site:i+1,site_key:'test'+i,la:101+i,carrier:2436+i,cc:32+i,received:true,tag:'R',freq_hz:460900000+i*25000})),census:{by_site:{'1':[{kind:'talkgroup',classification:'tetra_gssi',id:88}]}}}]};}
const select=d=>T.candidates(d).map(m=>({id:m.id,name:m.name,hz:m.hz,groups:m.groups,filter:false,privateCalls:false}));
test('native memory byte layout and strict round trip',()=>{
 const m={name:'N24LA101',hz:460900000,groups:[88,1066000],direct:false,filter:true,privateCalls:true};
 const r=T.record(m);assert.equal(r.length,25);assert.equal(r[0],1);assert.equal(r[1],6);assert.equal(r[18],2);
 assert.equal(new DataView(r.buffer).getUint32(2,true),460900000);assert.deepEqual(T.readRecord(r),m);
 assert.equal(T.readRecord(Uint8Array.of(2)),null);
});
test('fresh BIN uses native free settings keys, not DMR channels',()=>{
 const d=data(),r=T.assemble(d,select(d));assert.equal(r.ready,true,r.errors.join());
 const settings=M.nativeSettings(r.bytes);assert.equal(settings.entries.filter(e=>e.key>=0x1e10&&e.key<=0x1e1f).length,2);
 assert.equal(r.audit.mode,'receive_only');assert.equal(r.audit.added[0].cc,32);assert.equal(r.audit.added[0].mcc,222);
 assert.deepEqual(T.readRecord(settings.entries.find(e=>e.key===0x1e10).value).groups,[88]);
});
test('native merge preserves every old key and every byte outside KV including trailing data',()=>{
 const d=data(),initial=T.assemble(d,select(d).slice(0,1));
 let bytes=new Uint8Array(initial.bytes.length+9);bytes.set(initial.bytes);bytes.fill(0x71,initial.bytes.length);
 let area=K.decodeArea(bytes);K.putArea(bytes,[...area.entries,{key:0x1999,value:Uint8Array.of(4,5,6)},{key:0x1e11,value:Uint8Array.of(9,8,7)}]);
 const before=bytes.slice(),old=K.decodeArea(bytes).entries;
 const base=T.loadBase('base.bin',bytes),r=T.assemble(d,select(d).slice(1),base);
 assert.equal(r.ready,true,r.errors.join());assert.equal(r.audit.added[0].slot,3);
 assert.deepEqual(bytes,before);assert.equal(r.bytes.length,before.length);
 assert.ok(r.bytes.every((b,i)=>i>=K.KV_ADDR&&i<K.KV_ADDR+K.KV_SIZE||b===before[i]));
 const next=K.decodeArea(r.bytes).entries;
 for(const e of old)assert.deepEqual(next.find(n=>n.key===e.key).value,e.value);
 assert.ok(!JSON.stringify(r.audit).includes('1999'));
});
test('full slots and full storage fail atomically without truncation',()=>{
 const d=data(16),r=T.assemble(d,select(d));assert.equal(r.ready,true,r.errors.join());
 const base=T.loadBase('base.bin',r.bytes);const extra=T.assemble(data(),select(data()),base);assert.equal(extra.ready,false);assert.equal(extra.bytes,undefined);
 const empty=M.nativeSettings().bytes;K.putArea(empty,[{key:0x9999,value:new Uint8Array(4050)}]);
 const full=T.assemble(data(),select(data()),T.loadBase('base.bin',empty));assert.equal(full.ready,false);assert.equal(full.bytes,undefined);
});
test('unknown version, bad CRC, foreign/short BIN and YAML are rejected',()=>{
 for(const version of [0,2]){const bytes=M.nativeSettings().bytes;K.putArea(bytes,[]);bytes[K.KV_ADDR+4]=version;assert.throws(()=>T.loadBase('bad.bin',bytes));}
 const bytes=M.nativeSettings().bytes;K.putArea(bytes,[{key:1,value:Uint8Array.of(1)}]);bytes[K.KV_ADDR+20]^=1;assert.throws(()=>T.loadBase('bad.bin',bytes));
 assert.throws(()=>T.loadBase('base.yaml',new Uint8Array(10)),/YAML/);assert.throws(()=>T.loadBase('short.bin',new Uint8Array(10)));
});
test('predicted cells require acceptance; manual frequency and GSSI edits preserve evidence',()=>{
 const d=data();d.networks[0].nodes[0].received=false;d.networks[0].nodes[0].tag='P';const s=select(d);s[0].hz=461000000;s[0].groups=[89];
 assert.equal(T.assemble(d,s).ready,false);const r=T.assemble(d,s,null,{allowPredicted:true});assert.equal(r.ready,true);
 assert.equal(r.audit.added[0].acquired_hz,460900000);assert.equal(r.audit.added[0].hz,461000000);assert.equal(r.audit.added[0].manual_frequency,true);
 assert.equal(d.networks[0].nodes[0].freq_hz,460900000);
});
test('strict names, Unicode, group bounds, no automatic truncation or duplicate IDs',()=>{
 const d=data(),s=select(d);s[0].name='日本語日本語';assert.equal(T.assemble(d,s).ready,false);
 s[0].name='日本語';assert.equal(T.assemble(d,s).ready,true);
 for(const groups of [[0],[16777216],Array.from({length:33},(_,i)=>i+1)]){s[0].groups=groups;assert.equal(T.assemble(d,s).ready,false);}
 assert.throws(()=>T.groups('123 nope'));assert.deepEqual(T.groups('88 88,99;100'),[88,99,100]);
 assert.equal(T.assemble(d,[select(d)[0],select(d)[0]]).ready,false);
 s[0].groups=[];s[0].filter=true;assert.equal(T.assemble(d,s).ready,false);
});
test('multiple networks and reused frequencies remain distinct memories with source metadata',()=>{
 const d=data(1),other=structuredClone(d.networks[0]);other.key='TETRA:222-25';other.mnc=25;d.networks.push(other);
 const r=T.assemble(d,select(d));assert.equal(r.ready,true);assert.equal(r.audit.added.length,2);
 assert.deepEqual(r.audit.added.map(m=>m.mnc),[24,25]);assert.ok(r.warnings.some(w=>w.includes('ripetute')));
});

test('native names encode Latin-1 accents and BMP characters without mojibake',()=>{
 const d=data(),s=select(d);for(const name of ['Città','日本語','Sud→Nord']){s[0].name=name;const r=T.assemble(d,s);assert.equal(r.ready,true,r.errors.join());const entry=M.nativeSettings(r.bytes).entries.find(e=>e.key===0x1e10);assert.equal(T.readRecord(entry.value).name,name);}
 s[0].name='Radio😀';assert.equal(T.assemble(d,s).ready,false);
});
