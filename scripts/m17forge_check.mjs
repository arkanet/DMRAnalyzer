/* Interoperability only: external M17Forge reference is not shipped in DMRAnalyzer. */
import assert from 'node:assert/strict';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import '../dmranalyzer/web/merge-runtime.js';
import '../dmranalyzer/web/tetra-codeplug.js';
const root=path.resolve(process.argv[2]||'.compat/m17forge');
assert.equal(execFileSync('git',['-C',root,'rev-parse','HEAD'],{encoding:'utf8'}).trim(),'3e383b9e04e423e4b1b18edf9c8d66117c0fd8e0');
const {decodeTetra,encodeMemory}=await import(pathToFileURL(path.join(root,'site/static/js/codeplug/tetra.js')));
const {CodeplugImage}=await import(pathToFileURL(path.join(root,'site/static/js/codeplug/image.js')));
const {decode,encode,validate}=await import(pathToFileURL(path.join(root,'site/static/js/codeplug/model.js')));
const d={networks:[{key:'TETRA:222-24',protocol:'TETRA',mcc:222,mnc:24,nodes:[{site:1,site_key:'synthetic',la:101,carrier:2436,cc:40,tag:'R',received:true,freq_hz:460900000}],census:{by_site:{'1':[{kind:'talkgroup',classification:'tetra_gssi',id:88}]}}}]};
const c=TetraCodeplug.candidates(d)[0],s=[{...c,filter:true,privateCalls:true}],r=TetraCodeplug.assemble(d,s);
assert.equal(r.ready,true,r.errors.join());
const m=decodeTetra(r.bytes);assert.equal(m.length,1);assert.equal(m[0].hz,460900000);assert.deepEqual(m[0].groups,[88]);assert.equal(m[0].filter,true);assert.equal(m[0].direct,false);
for(const name of ['NET24','Città','日本語','Sud→Nord']){const named={...m[0],name,direct:false};assert.deepEqual(TetraCodeplug.record(named),encodeMemory(named));}
const model=decode(CodeplugImage.from(r.bytes));assert.equal(validate(model).filter(x=>x.level==='error').length,0);
const again=encode(model).bytes;assert.deepEqual(decodeTetra(again),m);
const existing=TetraCodeplug.loadBase('base.bin',again),added=TetraCodeplug.assemble(d,s,existing);assert.equal(added.ready,true);
assert.equal(decodeTetra(added.bytes).length,2);assert.deepEqual(decodeTetra(added.bytes)[0],m[0]);
console.log('M17Forge interoperability passed: memory encoder, native BIN import/save, flags, groups and append-only merge.');
