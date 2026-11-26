import {readFileSync,writeFileSync,existsSync,renameSync,rmSync,lstatSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import path from 'node:path';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const BASE_URL='https://raw.githubusercontent.com/vivaankheria29-code/YOGI/cf84ca4/skills-pack.json.gz';
function unpack(bytes,count){
  const data=JSON.parse(gunzipSync(bytes,{maxOutputLength:64*1024**2}));
  if(data.format!==1||!Array.isArray(data.skills)||data.skills.length!==count)throw Error('Invalid skill pack content.');
  return data.skills;
}
function supplements(root,catalog){
  const manifests=catalog.supplementPacks||[];
  if(!Array.isArray(manifests)||manifests.length>4)throw Error('Invalid supplemental skill packs.');
  const seen=new Set();
  return manifests.map(p=>{
    if(!/^[a-z0-9][a-z0-9-]*\.json\.gz$/.test(p.file)||seen.has(p.file)||!/^[a-f0-9]{64}$/.test(p.sha256)||!Number.isInteger(p.count)||p.count<1||p.count>10000)throw Error('Invalid supplemental skill manifest.');
    seen.add(p.file);const file=path.join(root,p.file),stat=lstatSync(file);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size>8*1024**2)throw Error('Invalid supplemental skill file.');
    const bytes=readFileSync(file);if(hash(bytes)!==p.sha256)throw Error('Blender skill supplement checksum failed.');
    return {count:p.count,skills:unpack(bytes,p.count)};
  });
}
export function loadSkillPacks(root,catalog){
  const extra=supplements(root,catalog),base=readFileSync(path.join(root,'skills-pack.json.gz'));
  if(hash(base)!==catalog.packSha256)throw Error('Skill pack integrity check failed.');
  const count=catalog.count-extra.reduce((n,p)=>n+p.count,0);
  if(count<1)throw Error('Invalid base skill count.');
  return [...unpack(base,count),...extra.flatMap(p=>p.skills)];
}
export async function ensureSkillPack(root,{fetch:fetcher=globalThis.fetch,log=console.log}={}){
  const catalog=JSON.parse(readFileSync(path.join(root,'skill-catalog.json'),'utf8'));
  supplements(root,catalog);
  const file=path.join(root,'skills-pack.json.gz');
  if(existsSync(file)){
    const stat=lstatSync(file);
    if(!stat.isFile()||stat.isSymbolicLink()||hash(readFileSync(file))!==catalog.packSha256)throw Error('Existing skill library is modified or corrupt. Preserve it and use a fresh YOGI folder.');
    return;
  }
  log('Downloading YOGI’s verified skill library (first start only)…');
  const response=await fetcher(BASE_URL,{signal:AbortSignal.timeout(180000)});
  if(!response.ok)throw Error('Skill library download failed. Check your connection and launch again.');
  const bytes=Buffer.from(await response.arrayBuffer());
  if(hash(bytes)!==catalog.packSha256)throw Error('Skill library checksum failed.');
  const temporary=file+'.'+randomUUID()+'.download';
  try{writeFileSync(temporary,bytes,{flag:'wx'});renameSync(temporary,file);}finally{rmSync(temporary,{force:true});}
}
