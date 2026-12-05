/* Integration check against the actual, pinned RadioFoundry importer/encoder. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import '../dmranalyzer/web/codeplug.js';
const root=process.argv[2];if(!root)throw Error('Usage: node scripts/radiofoundry_check.mjs /path/to/RadioFoundry');
const {empty,encode,decode,validate}=await import(pathToFileURL(path.resolve(root,'site/static/js/codeplug/model.js')));
const {importQdmr}=await import(pathToFileURL(path.resolve(root,'site/static/js/codeplug/qdmr.js')));
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'dmranalyzer-rf-'));
try{
  const program=`import json,pathlib\nfrom dmranalyzer.demo import make_demo\nfrom dmranalyzer.analyzer import analyze\nfrom dmranalyzer.profiles import make_profiles\np=pathlib.Path(${JSON.stringify(path.join(dir,'demo.zip'))});p.write_bytes(make_demo())\nprint(json.dumps(make_profiles(analyze(p))))`;
  const profile=JSON.parse(execFileSync(process.env.PYTHON||'python',['-c',program],{encoding:'utf8'}));
  const second=structuredClone(profile.networks[0]);second.key='LARGE:10';second.network_id=10;profile.networks.push(second);
  const selections=profile.networks.map((n,i)=>({key:n.key,sites:[1,2,3],siteColorCodes:[{site:1,colorCode:i===0?0:7}],par:i===0?3:2,channelEdits:[{id:'master:1',enabled:true,channel:1901,rxHz:421200000}]}));
  const r=DMRCodeplug.assemble(profile,selections,{allowProvisional:true,privateContacts:true,monitor:true});
  assert.equal(r.ready,true,r.errors.join('\n'));
  const m=empty(),result=importQdmr(m,r.yaml);assert.deepEqual(result.notes,[],'RadioFoundry changed/dropped fields');
  assert.equal(m.systems.length,2);assert.equal(m.contacts.length,r.document.contacts.length);assert.equal(m.rxLists.length,2);
  assert.ok(m.systems.every(s=>s.tx===false&&s.ownId===0&&s.fields.registerTalkgroups===false&&s.fields.noRoaming===false));
  assert.ok(m.channels.every(c=>c.kind===1&&c.rxOnly&&c.tagTx===false&&c.system));
  assert.equal(validate(m).filter(p=>p.level==='error').length,0);
  const again=decode(encode(m));assert.equal(again.systems.length,2);assert.ok(again.systems.every(s=>s.tx===false));
  assert.equal(again.contacts.length,m.contacts.length);assert.equal(again.channels.length,m.channels.length);
  for(const [i,s] of again.systems.entries()){assert.deepEqual(s.fields.sites,[1,2,3]);assert.equal(s.entries.find(e=>e.chan===1901).cc,i===0?0:7);}
  assert.equal(again.systems[0].fields.category,'a');assert.equal(again.systems[1].fields.category,'b');
  // Ordinary DMR fallback: no tagged trunk system, fixed slots, contacts and
  // network RX lists survive the official importer and binary round trip.
  const cap=structuredClone(profile.networks[0]);
  Object.assign(cap,{key:'CAPACITY_PLUS:FILE-synthetic',model:'CAPACITY_PLUS',protocol:'CAPACITY_PLUS',verified_topology:false,traffic_channels:[]});
  cap.sites=cap.sites.slice(0,1);cap.sites[0].channel=null;cap.sites[0].cc=0;
  cap.talkgroups=[{id:40,sites:[cap.sites[0].site]},{id:9999,sites:[cap.sites[0].site]}];
  const conventional=DMRCodeplug.assemble({networks:[cap]},[{key:cap.key}],{});
  assert.equal(conventional.ready,true,conventional.errors.join('\n'));
  const cm=empty();assert.deepEqual(importQdmr(cm,conventional.yaml).notes,[]);
  assert.equal(cm.systems.length,0);assert.equal(cm.channels.length,2);assert.equal(cm.zones.length,1);assert.equal(cm.rxLists.length,1);
  assert.deepEqual(cm.channels.map(c=>c.timeslot),[1,2]);
  assert.ok(cm.channels.every(c=>c.mode==='dmr'&&!c.kind&&c.rxOnly&&c.colorCode===0&&c.contact&&c.rxList===cm.rxLists[0]));
  assert.deepEqual(cm.rxLists[0].contacts.map(c=>c.id),[40,9999]);assert.equal(validate(cm).filter(p=>p.level==='error').length,0);
  const ca=decode(encode(cm));assert.equal(ca.systems.length,0);assert.equal(ca.channels.length,2);
  assert.deepEqual(ca.channels.map(c=>c.timeslot),[1,2]);assert.ok(ca.channels.every(c=>c.rxOnly&&c.colorCode===0&&c.contact.id===40&&c.rxList.contacts.length===2));
  assert.equal(ca.zones[0].channels.length,2);
  cap.talkgroups=cap.talkgroups.slice(0,1);
  const one=DMRCodeplug.assemble({networks:[cap]},[{key:cap.key,channelEdits:[{id:'master:'+cap.sites[0].site,enabled:true,slots:[2]}]}],{});
  const single=empty();assert.deepEqual(importQdmr(single,one.yaml).notes,[]);assert.equal(single.channels.length,1);assert.equal(single.rxLists.length,0);assert.equal(single.channels[0].contact.id,40);assert.equal(single.channels[0].timeslot,2);
  const mixed=DMRCodeplug.assemble({networks:[profile.networks[0],cap]},[selections[0],{key:cap.key}],{allowProvisional:true});
  assert.equal(mixed.ready,true);const mm=empty();assert.deepEqual(importQdmr(mm,mixed.yaml).notes,[]);
  assert.equal(mm.systems.length,1);assert.ok(mm.channels.some(c=>c.kind===1));assert.ok(mm.channels.some(c=>!c.kind&&c.mode==='dmr'));
  assert.equal(validate(mm).filter(p=>p.level==='error').length,0);
  console.log('RadioFoundry interoperability passed: YAML import, no dropped fields, validation, binary round trip, network references, conventional DMR zones/TG/lists/slots and RX-only flags.');
}finally{fs.rmSync(dir,{recursive:true,force:true});}
