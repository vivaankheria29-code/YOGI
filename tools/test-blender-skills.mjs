import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,copyFileSync,mkdtempSync,mkdirSync,rmSync,existsSync,readdirSync} from 'node:fs';
import {gunzipSync,gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadSkillCatalog,installBundledSkills,searchSkills,useDevelopmentSkill} from '../skill-library.mjs';
import {loadSkillPacks,ensureSkillPack} from '../skill-pack-download.mjs';
import {automaticSkillContext} from '../automatic-skills.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),connector=root;
const baseFile=process.env.YOGI_TEST_BASE_PACK||path.join(root,'skills-pack.json.gz');
const base=readFileSync(baseFile),catalog=loadSkillCatalog(connector),blender=catalog.skills.filter(s=>s.category==='blender');
const hash=b=>createHash('sha256').update(b).digest('hex');
const temp=mkdtempSync(path.join(os.tmpdir(),'yogi-blender-')),installation=path.join(temp,'installed');mkdirSync(installation);
after(()=>{assert.ok(path.basename(temp).startsWith('yogi-blender-'));rmSync(temp,{recursive:true,force:true});});
function fixture(name){const dir=path.join(temp,name);mkdirSync(dir);copyFileSync(path.join(connector,'skill-catalog.json'),path.join(dir,'skill-catalog.json'));copyFileSync(path.join(connector,'blender-skills.json.gz'),path.join(dir,'blender-skills.json.gz'));return dir;}

test('exactly 250 distinct authored workflows extend the existing 5750 entries',()=>{
  assert.equal(catalog.count,6000);assert.equal(blender.length,250);assert.equal(catalog.categories.blender,250);
  const original=JSON.parse(gunzipSync(base));
  assert.equal(original.skills.length,5750);
  assert.deepEqual(catalog.skills.filter(s=>s.category!=='blender').map(s=>s.name),original.skills.map(s=>s.name));
  assert.equal(new Set(blender.map(s=>s.recipe.group)).size,25);
  assert.equal(new Set(blender.map(s=>s.skillSha256)).size,250);
  for(const s of blender){assert.equal(s.provenance,'yogi-authored');assert.equal(s.storage,'on-demand');assert.equal(s.license,'MIT');assert.equal(new URL(s.sourceUrl).hostname,'docs.blender.org');assert.ok(s.name.length<=64);}
});

test('every file in all 6000 skills matches the complete content manifest',()=>{
  const dir=fixture('all-content');writeFileSync(path.join(dir,'skills-pack.json.gz'),base);
  const packed=loadSkillPacks(dir,catalog);assert.equal(packed.length,6000);
  const indexed=new Map(packed.map(s=>[s.name,s]));assert.equal(indexed.size,6000);
  for(const s of catalog.skills){
    const payload=indexed.get(s.name);assert.equal(payload.files.length,s.files.length);
    for(const f of s.files){const bytes=Buffer.from(payload.files.find(p=>p.path===f.path).data,'base64');assert.equal(bytes.length,f.bytes);assert.equal(hash(bytes),f.sha256);}
  }
});

test('Blender workflows install, load on demand and preserve locally edited instructions',()=>{
  const pack=readFileSync(path.join(connector,'blender-skills.json.gz'));
  const subset={...structuredClone(catalog),count:250,skills:blender,categories:{blender:250},supplementPacks:[],packSha256:hash(pack)};
  writeFileSync(path.join(installation,'skill-catalog.json'),JSON.stringify(subset));writeFileSync(path.join(installation,'skills-pack.json.gz'),pack);
  const first=installBundledSkills(installation);assert.equal(first.installed,250);assert.equal(first.newlyInstalled,250);assert.deepEqual(first.conflicts,[]);
  assert.equal(installBundledSkills(installation).cached,250);
  for(const s of blender){const loaded=useDevelopmentSkill(installation,{name:s.name});assert.ok(loaded.text.includes('## Workflow'));assert.ok(loaded.text.length<90000);assert.equal(hash(Buffer.from(loaded.text)),s.skillSha256);}
  const target=path.join(installation,'workspace/.yogi/skills',blender[0].name,'SKILL.md');writeFileSync(target,'User customization');
  assert.deepEqual(installBundledSkills(installation).conflicts,[blender[0].name]);assert.equal(readFileSync(target,'utf8'),'User customization');
  const original=JSON.parse(gunzipSync(pack)).skills[0].files.find(f=>f.path==='SKILL.md');writeFileSync(target,Buffer.from(original.data,'base64'));
  // Exercise routing with the actual complete catalog, while only the new skills need disk installation.
  writeFileSync(path.join(installation,'skill-catalog.json'),JSON.stringify(catalog));
});

test('category search paginates all Blender skills and keeps other categories separate',()=>{
  const names=[];for(let offset=0;offset<250;offset+=20){const result=searchSkills(connector,{category:'blender',offset,limit:20});assert.equal(result.total,250);names.push(...result.skills.map(s=>s.name));}
  assert.equal(new Set(names).size,250);
  assert.equal(searchSkills(connector,{query:'inverse kinematics',category:'blender'}).skills[0].name,'yogi-blender-inverse-kinematics');
  assert.ok(searchSkills(connector,{category:'frontend'}).skills.every(s=>s.category==='frontend'));
});

test('automatic routing selects task-specific Blender guidance, including overlapping animation requests',()=>{
  const cases=[
    ['Use Blender to repair UV stretch','uv-stretch-repair'],
    ['Blender bake normal maps from high to low','bake-normal-maps'],
    ['Blender inverse kinematics rig','inverse-kinematics'],
    ['Build a Blender Geometry Nodes scatter system','geometry-nodes-scatter'],
    ['Blender Python operator context in background','python-operator-context'],
    ['Animate a Blender camera orbit video','camera-orbit'],
    ['Blender cloth pressure inflation','cloth-pressure'],
    ['Blender render transparent background','render-transparent-background'],
    ['Blender Grease Pencil frame animation','grease-pencil-animation'],
    ['Blender glTF export','gltf-export']
  ];
  for(const [request,expected] of cases){const result=automaticSkillContext(installation,{request});assert.equal(result.skills[0]?.name,'yogi-blender-'+expected,request);assert.ok(result.context.includes('## Workflow'));assert.ok(result.skills.every(s=>s.category==='blender'));}
  assert.equal(automaticSkillContext(installation,{request:'Blender model a chair without skills'}).optedOut,true);
  assert.deepEqual(automaticSkillContext(installation,{request:'What is the capital of France?'}).skills,[]);
  assert.ok(automaticSkillContext(installation,{request:'Build a React website'}).skills.every(s=>s.category!=='blender'));
});

test('first start fetches the pinned base once and later starts work offline',async()=>{
  const dir=fixture('download');let calls=0;
  await ensureSkillPack(dir,{fetch:async url=>{calls++;assert.ok(url.includes('/cf84ca4/'));return new Response(base);},log:()=>{}});
  assert.equal(calls,1);assert.equal(hash(readFileSync(path.join(dir,'skills-pack.json.gz'))),catalog.packSha256);
  await ensureSkillPack(dir,{fetch:async()=>{throw Error('Offline');},log:()=>{}});
  assert.equal(loadSkillPacks(dir,catalog).length,6000);
});

test('checksum failures preserve existing files and reject downloads before installation',async()=>{
  const bad=fixture('bad-download');await assert.rejects(ensureSkillPack(bad,{fetch:async()=>new Response('bad'),log:()=>{}}),/checksum/);assert.equal(existsSync(path.join(bad,'skills-pack.json.gz')),false);
  const edited=fixture('edited');writeFileSync(path.join(edited,'skills-pack.json.gz'),'custom existing data');await assert.rejects(ensureSkillPack(edited,{log:()=>{}}),/modified or corrupt/);assert.equal(readFileSync(path.join(edited,'skills-pack.json.gz'),'utf8'),'custom existing data');
  const extra=fixture('bad-extra');writeFileSync(path.join(extra,'blender-skills.json.gz'),'bad');let fetched=false;await assert.rejects(ensureSkillPack(extra,{fetch:async()=>{fetched=true;return new Response(base);},log:()=>{}}),/supplement checksum/);assert.equal(fetched,false);
  assert.ok(readdirSync(bad).every(f=>!f.endsWith('.download')));
});
