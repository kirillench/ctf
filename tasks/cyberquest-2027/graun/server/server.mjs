import http from 'node:http';
import fs from 'node:fs';
import {generate,ids,fields,resolve,approve,token,limit} from './relay.mjs';
import {html,pages} from './views.mjs';
const types={svg:'image/svg+xml',webp:'image/webp',css:'text/css',ttf:'font/ttf',png:'image/png',js:'text/javascript'};
const files=new Map(['paper.css','desk-scene.webp','radio-relay.webp','case-icon.png',
 'fonts/ArchiveMono-Regular.ttf','fonts/ArchiveSerif-Bold.ttf','desk.js','sector.webp','fibre.svg','fonts/Caveat_400Regular.ttf'].map(x=>
 ['/'+x,[types[x.split('.').pop()],fs.readFileSync(new URL('./public/'+x,import.meta.url))]]));
const flag=process.env.FLAG;
if(!flag || flag.length>256)throw Error('Set FLAG in the environment or use node --env-file=.env server.mjs');
const cases=new Map(), lifetime=6*3600000;
const maxCases=Number(process.env.MAX_CASES||1000);
if(!Number.isSafeInteger(maxCases)||maxCases<1)throw Error('MAX_CASES must be a positive integer');
const startValue=process.env.COMPETITION_START?.trim();
if(startValue && !/(?:Z|[+-]\d{2}:\d{2})$/i.test(startValue))throw Error('COMPETITION_START must include a timezone');
const startTime=startValue?Date.parse(startValue):null;
if(startValue && !Number.isFinite(startTime))throw Error('Invalid COMPETITION_START');
function purge(){
 for(const [key,c] of cases)if(Date.now()-c.last>lifetime)cases.delete(key);
}
setInterval(purge,60000).unref();
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
 res.setHeader('Referrer-Policy','no-referrer');
 function send(status,data,typ='application/json; charset=utf-8'){
  res.writeHead(status,{'Content-Type':typ});
  res.end(Buffer.isBuffer(data)||typeof data==='string'?data:JSON.stringify(data));
 }
 const fail=(n,error)=>send(n,{error});
 try{
  const path=req.url.split('?')[0], method=req.method;
  if(path==='/health')return send(200,{ok:true});
  if(startTime===null || Date.now()<startTime){
   res.setHeader('Retry-After','60');
   return fail(403,'not_started');
  }
  if(method==='GET'&&files.has(path)){
   const [mime,bytes]=files.get(path);return send(200,bytes,mime);
  }
  const page=pages.includes(path);
  const begin=path==='/api/begin';
  const sid=/(?:^|;\s*)graun_case=([a-f0-9]{48})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
  let c=cases.get(sid);
  if(c && Date.now()-c.last>lifetime){cases.delete(sid);c=null;}
  if(!c&&(page||begin)&&method==='GET'){
   if(cases.size>=maxCases){purge();if(cases.size>=maxCases)return fail(503,'capacity');}
   const id=token(24);
   c=generate();cases.set(id,c);
   res.setHeader('Set-Cookie','graun_case='+id+'; HttpOnly; SameSite=Lax; Path=/'+(process.env.SECURE_COOKIE==='1'?'; Secure':''));
  }
  if(!c)return fail(428,'open /api/begin');
  c.last=Date.now();
  if(method==='GET'){
   if(page)return send(200,html(path,c),'text/html; charset=utf-8');
   if(begin||path==='/api/case')return send(200,{
     ids,fields,limit,used:c.docs.map(d=>d.probes.size),reportsLeft:30-c.attempts,
     flips:c.flips,logs:c.logs,tape:'/api/reel.bin'});
   if(path==='/api/reel.bin')return send(200,c.tape,'application/octet-stream');
   if(path==='/api/notebook')return send(200,c.docs.map(d=>[...d.probes].map(([x,l])=>
    [x,l.tags[0],...(l.seen?[l.check,l.tags[1]]:[])])));
   const i=ids.findIndex(s=>path==='/api/relay/'+s);
   if(i!==-1){
    const d=c.docs[i];
    let x=0;
    for(const [j,[name,zero,one]] of fields.entries()){
     const v=req.headers[name.toLowerCase()]??zero;
     if(v===one)x|=1<<j;else if(v!==zero)return fail(400,name);
    }
    const l=resolve(d,x);
    if(!d.probes.has(x)&&d.probes.size>=limit)return fail(429,'reel full');
    d.probes.set(x,l);
    const tag='"'+l.tags[0]+'"';
    res.setHeader('ETag',tag);
    res.setHeader('X-Graun-Left',limit-d.probes.size);
    if(req.headers['if-none-match']===tag){
     l.seen=true;
     res.setHeader('X-Graun-Check',l.check);
     res.setHeader('X-Graun-Next','"'+l.tags[1]+'"');
     res.writeHead(304);return res.end();
    }
    return send(200,{document:ids[i],edition:1,copy:l.tags[0]});
   }
  }
  if(method==='POST'&&path==='/api/report'){
   if(req.headers['content-type']?.split(';')[0]!=='application/json')return fail(415,'json');
   if(c.attempts>=30)return fail(429,'reports exhausted');
   const chunks=[];let n=0;
   for await (const chunk of req){n+=chunk.length;if(n>16384)return fail(413,'size');chunks.push(chunk);}
   let p;
   try{p=JSON.parse(Buffer.concat(chunks).toString());}catch{return fail(400,'json');}
   if(c.attempts>=30)return fail(429,'reports exhausted');
   c.attempts++;
   if(approve(c,p))return send(200,{result:'accepted',flag});
   return send(200,{result:'incorrect',reportsLeft:30-c.attempts});
  }
  return fail(404,'route');
 }catch{if(!res.headersSent)fail(400,'request');else res.end();}
});
server.requestTimeout=15000;
server.headersTimeout=10000;
server.maxRequestsPerSocket=4096;
server.listen(Number(process.env.PORT||8787),process.env.HOST||'127.0.0.1',()=>{
 console.log('Graun ready on port '+server.address().port);
});
