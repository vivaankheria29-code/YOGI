import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,copyFileSync,readFileSync,rmSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

test('packaged server exposes Blender search and all 6000 installed skills',async()=>{
  const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),dir=mkdtempSync(path.join(os.tmpdir(),'yogi-integration-'));
  const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
  for(const name of ['server.bundle.mjs','skill-catalog.json','blender-skills.json.gz'])copyFileSync(path.join(root,name),path.join(dir,name));
  copyFileSync(process.env.YOGI_TEST_BASE_PACK||path.join(root,'skills-pack.json.gz'),path.join(dir,'skills-pack.json.gz'));
  const child=spawn(process.execPath,[path.join(dir,'server.bundle.mjs')],{cwd:dir,env:{...process.env,PORT:String(port)},windowsHide:true,stdio:['ignore','pipe','pipe']});
  let logs='';child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);
  try{
    let response;
    for(let i=0;i<600;i++){if(child.exitCode!==null)throw Error(logs);try{response=await fetch('http://127.0.0.1:'+port+'/api/skills?category=blender&q=normal',{signal:AbortSignal.timeout(1000)});if(response.ok)break;}catch{}await new Promise(r=>setTimeout(r,200));}
    assert.ok(response?.ok,logs);const data=await response.json();assert.equal(data.status.total,6000);assert.equal(data.status.installed,6000);assert.equal(data.status.categories.blender,250);
    assert.ok(data.skills.some(s=>s.name==='yogi-blender-bake-normal-maps'));
    assert.ok(data.skills.every(s=>s.category==='blender'));
    const all=await (await fetch('http://127.0.0.1:'+port+'/api/skills')).json();assert.equal(all.total,6000);
    const invalid=await fetch('http://127.0.0.1:'+port+'/api/skills?category=unknown');assert.equal(invalid.status,400);
    const status=JSON.parse(readFileSync(path.join(dir,'workspace/yogi-skills-status.json')));assert.equal(status.installed,6000);assert.deepEqual(status.conflicts,[]);
  }finally{const stopped=once(child,'close');child.kill();await stopped;assert.ok(path.basename(dir).startsWith('yogi-integration-'));rmSync(dir,{recursive:true,force:true});}
});
