import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';

async function check(start, afterStart=false){
 const child=spawn(process.execPath,[fileURLToPath(new URL('../server/server.mjs',import.meta.url))],{
  env:{...process.env,FLAG:'FLAG{start-test}',HOST:'127.0.0.1',PORT:'0',COMPETITION_START:start},
  stdio:['ignore','pipe','inherit'],
 });
 const exited=once(child,'exit');
 try{
  let output='';
  const port=await new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>reject(Error('Server startup timed out')),10000);
   child.once('error',reject);
   child.once('exit',()=>{clearTimeout(timeout);reject(Error('Server exited before startup'));});
   child.stdout.on('data',data=>{
    output+=data;
    const match=/Graun ready on port (\d+)/.exec(output);
    if(match){clearTimeout(timeout);resolve(Number(match[1]));}
   });
  });
  const base=`http://127.0.0.1:${port}`;
  assert.equal((await fetch(base+'/health')).status,200);
  for(const path of ['/','/case','/paper.css','/api/begin','/api/reel.bin']){
   const response=await fetch(base+path);
   assert.equal(response.status,403,path);
   assert.equal(response.headers.get('set-cookie'),null);
   assert.equal((await response.json()).error,'not_started');
  }
  assert.equal((await fetch(base+'/api/report',{
   method:'POST',headers:{'Content-Type':'application/json'},body:'{}',
  })).status,403);
  if(afterStart){
   await new Promise(resolve=>setTimeout(resolve,Math.max(0,Date.parse(start)-Date.now()+50)));
   assert.equal((await fetch(base+'/')).status,200);
   assert.equal((await fetch(base+'/api/begin')).status,200);
  }
 }finally{
  child.kill();
  await exited;
 }
}

await check('');
await check(new Date(Date.now()+2000).toISOString(),true);
console.log('Start gate OK: closed without a date, closed before start, opens after start.');
