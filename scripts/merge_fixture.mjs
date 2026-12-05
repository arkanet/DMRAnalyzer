/* Synthetic fixture for browser merge checks; never includes user files or IDs. */
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const root=process.argv[2],out=process.argv[3];
if(!root||!out)throw Error('Usage: node scripts/merge_fixture.mjs RadioFoundry output-directory');
const {empty,encode}=await import(pathToFileURL(path.resolve(root,'site/static/js/codeplug/model.js')));
const {importQdmr}=await import(pathToFileURL(path.resolve(root,'site/static/js/codeplug/qdmr.js')));
const {stringify}=await import(pathToFileURL(path.resolve(root,'site/static/js/codeplug/yaml.js')));
const doc={version:'0.15.1',settings:{defaultID:'own1'},radioIDs:[{dmr:{id:'own1',name:'TEST',number:12345}}],
 contacts:[{dmr:{id:'old_contact',name:'Existing TG',type:'GroupCall',number:40}}],
 groupLists:[{id:'old_list',name:'Existing list',contacts:['old_contact']}],
 channels:[{dmr:{id:'old_channel',name:'Existing channel',rxFrequency:'145.5 MHz',txFrequency:'145.5 MHz',rxOnly:false,colorCode:1,timeSlot:'TS1',contact:'old_contact',groupList:'old_list'}}],
 zones:[{id:'old_zone',name:'Existing zone',A:['old_channel'],B:[]}],radioFoundry:{systems:[]},
 testMetadata:{marker:'BASE_PRIVATE_MARKER_XYZ'}};
const text=stringify(doc),model=empty();importQdmr(model,text);model.general.radioName='TEST';
const bytes=encode(model).bytes;bytes.set(new TextEncoder().encode('BASE_PRIVATE_MARKER_XYZ'),0x11000);
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'synthetic_base.yaml'),text);fs.writeFileSync(path.join(out,'synthetic_base.bin'),bytes);
