/* External editor ABI check; the fork's code is used for testing, not bundled. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import '../dmranalyzer/web/codeplug.js';
import '../dmranalyzer/web/merge-runtime.js';
const rf=path.resolve(process.argv[2]||'.compat/radiofoundry'),fork=path.resolve(process.argv[3]||'.compat/capplus');
assert.equal(execFileSync('git',['-C',fork,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),'055fd17205a04df768b9554015a2176acf8efa40');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'dmra-capplus-'));
try{
 fs.cpSync(path.join(rf,'site'),temp,{recursive:true});
 for(const name of ['tier3-dialing.patch','capacity-plus.patch'])execFileSync('git',['apply','--unsafe-paths',path.join(fork,'integration/cps',name)],{cwd:temp});
 const {empty,decode,encode,validate}=await import(pathToFileURL(path.join(temp,'static/js/codeplug/model.js')));
 const {importQdmr}=await import(pathToFileURL(path.join(temp,'static/js/codeplug/qdmr.js')));
 const {CodeplugImage}=await import(pathToFileURL(path.join(temp,'static/js/codeplug/image.js')));
 const {t3System}=await import(pathToFileURL(path.join(temp,'static/js/codeplug/mode_t3.js')));
 const p={key:'CAPACITY_PLUS:SYNTHETIC',model:'CAPACITY_PLUS',protocol:'CAPACITY_PLUS',sites:[{site:2,received:true,tag:'R',channel:1,freq_hz:420500000,cc:4}],traffic_channels:[{site:2,tag:'R',channel:2,freq_mhz:'420.52500',cc:7}],talkgroups:[{id:40,sites:[2]},{id:88,sites:[2]}],contacts:[]};
 const r=DMRCodeplug.assemble({networks:[p]},[{key:p.key,motorolaMode:'experimental'}],{});assert.equal(r.ready,true,r.errors.join());
 const m=empty();assert.deepEqual(importQdmr(m,r.yaml).notes,[]);assert.equal(validate(m).filter(p=>p.level==='error').length,0);
 const bytes=encode(m).bytes,again=decode(CodeplugImage.from(bytes)),s=again.systems[0];
 assert.equal(s.fields.capPlus,true);assert.equal(s.fields.capPlusTx,false);assert.equal(s.fields.dialGroups,false);assert.equal(s.tx,false);
 assert.equal(s.fields.noRoaming,true);assert.equal(s.fields.registerTalkgroups,false);assert.equal(s.fields.learnSystem,false);
 assert.deepEqual(s.entries.map(e=>[e.chan,e.cc]),[[1,4],[2,7]]);assert.ok(again.channels.every(c=>c.kind===1&&c.rxOnly&&!c.tagTx&&c.system===s));
 assert.ok(s.raw);const decoded=t3System.decode(t3System.encode(s.fields,new Uint8Array()));assert.equal(decoded.capPlus,true);
 const result=DMRMerge.merge(DMRMerge.loadBase('base.bin',bytes),DMRCodeplug.assemble({networks:[{...p,key:'CAPACITY_PLUS:OTHER',sites:[{...p.sites[0],freq_hz:430500000}],traffic_channels:[]}]},[{key:'CAPACITY_PLUS:OTHER',motorolaMode:'experimental'}],{}).yaml);
 const merged=decode(CodeplugImage.from(result.bytes));assert.equal(merged.systems.length,2);assert.ok(merged.systems.every(s=>s.fields.capPlus&&!s.fields.capPlusTx));
 console.log('Experimental Capacity Plus editor compatibility passed: patched reference YAML, flags, LCN/CC, native BIN and append merge.');
}finally{fs.rmSync(temp,{recursive:true,force:true});}
