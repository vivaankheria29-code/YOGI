import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const baseFile=process.argv[2];
if(!baseFile)throw Error('Pass the verified original skills-pack.json.gz path.');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const baseBytes=readFileSync(baseFile),base=JSON.parse(gunzipSync(baseBytes,{maxOutputLength:64*1024**2}));
const originalHash='788b8d8615c13618eaa11648a2368fe34c3588cde557bd49f29f241c5f536c91';
if(hash(baseBytes)!==originalHash||base.format!==1||base.skills.length!==5750)throw Error('Unexpected original skill pack.');
const groups=JSON.parse(readFileSync(path.join(root,'skills/blender-recipes.json'),'utf8'));
if(groups.length!==25||groups.some(g=>g.topics.length!==10))throw Error('Expected 25 groups of 10 distinct Blender workflows.');
const license='MIT License\n\nCopyright (c) 2026 YOGI contributors\n\nPermission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.\n';
const catalog=JSON.parse(readFileSync(path.join(root,'skill-catalog.json'),'utf8'));
// Regeneration replaces only this authored namespace, preserving all earlier entries.
catalog.skills=catalog.skills.filter(s=>!s.name.startsWith('yogi-blender-'));
if(catalog.skills.length!==5750)throw Error('Unexpected baseline catalog.');
const packed=[],entries=[];
for(const group of groups){
  const reference=group.reference.startsWith('https:')?group.reference:'https://docs.blender.org/manual/en/latest/'+group.reference;
  for(const [slug,title,workflow] of group.topics){
    const name='yogi-blender-'+slug;
    const description=`${title} in Blender. Use for ${slug.replaceAll('-',' ')} tasks in .blend projects. ${workflow.split(';')[0]}.`;
    const steps=workflow.split(';').map((step,i)=>`${i+1}. ${step.trim().replace(/^./,c=>c.toUpperCase()).replace(/\.$/,'')}.`).join('\n');
    const text=`---\nname: ${name}\ndescription: ${JSON.stringify(description)}\n---\n\n# ${title}\n\nApply this workflow to ${group.group.toLowerCase()} in Blender. Work within the requested asset, shot or automation task.\n\n## Establish context\n\nInspect the existing .blend scene, intended output and installed Blender version before editing. Preserve a recoverable source copy when changing existing assets. Resolve version-sensitive operators, node sockets and properties against that installed version's API; the linked latest reference is an entry point, not a fixed compatibility promise.\n\n## Workflow\n\n${steps}\n\n## Validate\n\n${group.checks}\nSave the editable .blend and any requested exports to the user's chosen project folder. Report the actual files and checks performed. If Blender or a required execution tool is unavailable, provide the script or steps and state that they were not executed. Loading this skill does not install software or run Blender.\n\n## Reference\n\n[Official Blender documentation](${reference}). This is an original YOGI workflow, not an upstream skill or an excerpt from the manual.\n`;
    const files=[{path:'SKILL.md',bytes:Buffer.from(text)},{path:'LICENSE.txt',bytes:Buffer.from(license)}];
    const entry={name,description,category:'blender',license:'MIT',repo:null,commit:null,path:name+'/SKILL.md',skillSha256:hash(files[0].bytes),sourceUrl:reference,provenance:'yogi-authored',storage:'on-demand',recipe:{subject:slug,group:group.group,task:'workflow',delivery:'standard'},files:files.map(f=>({path:f.path,sha256:hash(f.bytes),bytes:f.bytes.length,executable:false}))};
    entries.push(entry);packed.push({name,files:files.map(f=>({path:f.path,data:f.bytes.toString('base64')}))});
  }
}
if(new Set(entries.map(s=>s.name)).size!==250)throw Error('Duplicate Blender skill.');
const supplement=gzipSync(Buffer.from(JSON.stringify({format:1,skills:packed})),{level:9});
catalog.skills.push(...entries);catalog.count=catalog.skills.length;catalog.categories.blender=250;catalog.packSha256=hash(baseBytes);catalog.version='2026-11-26-blender-'+hash(supplement).slice(0,12);
catalog.supplementPacks=[{file:'blender-skills.json.gz',sha256:hash(supplement),count:250}];
catalog.sources=catalog.sources.filter(s=>s.name!=='Original YOGI Blender workflows');
catalog.sources.push({name:'Original YOGI Blender workflows',count:250,provenance:'yogi-authored',license:'MIT',repo:null,commit:null,reference:'https://docs.blender.org/manual/en/latest/'});
writeFileSync(path.join(root,'skill-catalog.json'),JSON.stringify(catalog));
writeFileSync(path.join(root,'blender-skills.json.gz'),supplement);
mkdirSync(path.join(root,'work'),{recursive:true});
writeFileSync(path.join(root,'work/skills-pack.json.gz'),baseBytes);
writeFileSync(path.join(root,'BLENDER-SKILLS.md'),`# Blender skills\n\n250 original, task-specific workflows in 25 groups. Total YOGI library: 6,000 skills.\n\nSearch for Blender in the skill library, choose the Blender category, or ask a Blender question to load relevant guidance automatically. Skills are stored on the user's device and read on demand. Blender must be installed to execute Blender tasks; these instructions do not install it or provide a Blender control connection.\n\nThe connector includes the small Blender supplement. First launch downloads the unchanged pinned original library, verifies both SHA-256 digests and assembles the verified 6,000-skill pack locally. No history or user data is uploaded.\n\n## Workflows\n\n`+groups.map(g=>'### '+g.group+'\n\n'+g.topics.map(([slug,title])=>'- `yogi-blender-'+slug+'` — '+title).join('\n')).join('\n\n')+'\n');
console.log(JSON.stringify({total:catalog.count,blender:entries.length,groups:groups.length,supplementBytes:supplement.length,packSha256:catalog.packSha256}));
