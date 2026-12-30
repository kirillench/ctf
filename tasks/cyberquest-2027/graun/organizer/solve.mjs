// Standalone black-box reference. Uses exclusively the public player interface.
import http from 'node:http';
import https from 'node:https';
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
export function client(url){
 let cookie='';
 const get=(path,headers={},data=null)=>new Promise((resolve,reject)=>{
  const post=data===null?null:JSON.stringify(data);
  const target=new URL(path,url);
  const r=(target.protocol==='https:'?https:http).request(target,{
   method:post===null?'GET':'POST',
   headers:{...headers,...(cookie?{Cookie:cookie}:{}),...(post?{'Content-Type':'application/json'}:{})}
  },res=>{
   if(res.headers['set-cookie'])cookie=res.headers['set-cookie'][0].split(';')[0];
   const parts=[];
   res.on('data',x=>parts.push(x));
   res.on('end',()=>{
    const bytes=Buffer.concat(parts);
    if(![200,304].includes(res.statusCode))return reject(Error(path+' '+res.statusCode+' '+bytes.toString()));
    resolve({h:res.headers,bytes,json:()=>JSON.parse(bytes.toString())});
   });
   res.on('error',reject);
  });
  r.on('error',reject);r.setTimeout(15000,()=>r.destroy(Error('timeout')));r.end(post);
 });
 return get;
}
async function scan(get,meta,id){
 const cache=new Map(),cover=[];
 async function read(x,cond){
  if(!cond&&cache.has(x))return cache.get(x);
  const headers={};
  meta.fields.forEach(([h,,one],i)=>{if(x>>i&1)headers[h]=one;});
  if(cond)headers['If-None-Match']='"'+cond+'"';
  const {h}=await get('/api/relay/'+id,headers);
  if(cond)return [h['x-graun-check'],JSON.parse(h['x-graun-next'])];
  const tag=JSON.parse(h.etag);cache.set(x,tag);return tag;
 }
 for(let x=0;x<4096;x++){
  if(cover.some(l=>(x&l.mask)===l.value))continue;
  const tag=await read(x);
  let mask=0,pattern='';
  for(let i=0;i<12;i++){
   if(!(x>>i&1)&&await read(x^(1<<i))===tag){pattern+='-';continue;}
   mask|=1<<i;pattern+=String(x>>i&1);
  }
  const [check,next]=await read(x,tag);
  cover.push({mask,value:x&mask,row:[pattern,tag,check],bytes:[tag,next].map(s=>parseInt(s.slice(-2),16))});
 }
 if(cover.length!==16||cache.size>meta.limit)throw Error('partition');
 return cover;
}
export async function collect(get){
 const meta=(await get('/api/begin')).json(),cards=[];
 for(const id of meta.ids)cards.push(await scan(get,meta,id));
 return {meta,cards,tape:(await get(meta.tape)).bytes};
}
export function reconstruct({meta,cards,tape}){
 const reels=cards.map((cover,i)=>Array.from({length:42},(_,j)=>{
  const v=tape.readUInt16LE(2*(3*j+i));
  if(v>>13!==(j%8))throw Error('reel');
  const idx=cover.findIndex(l=>(v&l.mask)===l.value);
  return {key:16*i+idx,force:v>>12&1,bytes:cover[idx].bytes};
 }));
 // LRU distance depends only on the common input. For every possible tuning
 // track last refresh per item. Restore it by stack depth on backtracking.
 const tunes=Array.from({length:30},(_,k)=>{
  const b=+(k>=15);
  return [4+b*3+Math.floor(k%15/5),7+b*6+k%5];
 });
 const last=new Int16Array(48).fill(-1), origin=meta.flips.map(ff=>
  Array.from({length:126},(_,t)=>ff.filter(x=>x<=t).length%2));
 const order=new Uint8Array(126),keys=new Uint8Array(126),pos=[0,0,0];
 const obs=meta.logs.map(log=>Array.from({length:126},(_,t)=>log.find(w=>w.to>=t)));
 const refresh=new Int16Array(30*48),undo=new Int16Array(30*126);
 const codes=new Uint8Array(30*126),sums=new Uint16Array(30*127);
 // Pack each window's five counters into five 5-bit lanes.
 const counts=new Int32Array(30*127),dead=0x1084210;
 const want=obs.map(log=>log.map(w=>w.M+(w.R<<5)+(w.U<<10)+(w.S<<15)+((w.to-w.from+1-w.M-w.R-w.U-w.S)<<20)));
 let nodes=0;
 function step(t,key,dist,event,doc,active,b){
  const w=obs[b][t],j=t-w.from+1,ed=origin[doc][t],goal=want[b][t];
  const start=(j===1),end=(t===w.to);
  let keep=0;
  while(active){
   const bit=active&-active,k=31-Math.clz32(bit);active^=bit;
   const addr=k*48+key,p=t*30+k,old=refresh[addr];
   let served=ed,z;
   if(dist>tunes[k][0])z=0;
   else if(event.force||t-old>=tunes[k][1])z=origin[doc][old]===ed?1:2;
   else{served=origin[doc][old];z=served===ed?4:3;}
   const c=(start?0:counts[p])+(1<<(z*5));
   if((goal-c)&dead)continue;
   const s=((start?0:sums[p])+j*j*event.bytes[served])%61;
   if(end&&s!==w.punch)continue;
   undo[p]=old;if(z<3)refresh[addr]=t;
   counts[p+30]=c;sums[p+30]=s;codes[p]=z;
   keep|=bit;
  }
  return keep;
 }
 function dfs(t,A,B){
  if(t===126){
   const pair=[A,B].map(x=>31-Math.clz32(x&-x));
   return {order:Array.from(order,x=>'RDB'[x]).join(''),tune:pair.map(k=>tunes[k]),
    traces:pair.map(k=>Array.from(order,(_,i)=>'MRUSF'[codes[30*i+k]]).join(''))};
  }
  for(let d=0;d<3;d++){
   if(pos[d]===42)continue;
   nodes++;
   const ev=reels[d][pos[d]],key=ev.key,prev=last[key];
   let dist=1;
   if(prev<0)dist=99;
   else for(let j=t-1;j>prev;j--)if(last[keys[j]]===j)dist++;
   const a=step(t,key,dist,ev,d,A,0);
   if(!a)continue;
   const b=step(t,key,dist,ev,d,B,1);
   if(b){
    order[t]=d;keys[t]=key;last[key]=t;pos[d]++;
    const r=dfs(t+1,a,b);
    if(r)return r;
    pos[d]--;last[key]=prev;
   }
   for(let v=a|b;v;v&=v-1){
    const k=31-Math.clz32(v&-v);
    refresh[k*48+key]=undo[t*30+k];
   }
  }
  return null;
 }
 const r=dfs(0,32767,32767<<15);
 if(!r)throw Error('no witness after '+nodes+' branches');
 return {nodes,report:{maps:cards.map(a=>a.map(l=>l.row)),...r}};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const get=client(process.argv[2]||'http://127.0.0.1:8787');
 const inputs=await collect(get);
 const {nodes,report}=reconstruct(inputs);
 if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(report,null,2));
 const r=(await get('/api/report',{},report)).json();
 console.log('Profiles:',(await get('/api/case')).json().used,'Branches:',nodes,'Tuning:',report.tune);
 console.log(r);if(r.result!=='accepted')process.exitCode=1;
}
