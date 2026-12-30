import {collect,client,reconstruct} from './solve.mjs';
import assert from 'node:assert/strict';
const url=process.argv[2]||'http://127.0.0.1:8787';
let hi=0;
for(let trial=0;trial<Number(process.argv[3]||3);trial++){
 const get=client(url);
 const sample=await collect(get);
 const {nodes,report}=reconstruct(sample);
 const used=(await get('/api/case')).json().used;
 hi=Math.max(...used,hi);
 assert(hi<=161);
 const submit=async body=>(await get('/api/report',{},body)).json();
 const bad=async body=>assert.equal((await submit(body)).result,'incorrect');
 await bad({...report,order:'R'.repeat(126)});
 await bad({...report,traces:['M'.repeat(126),report.traces[1]]});
 await bad({...report,tune:[[7,8],[9,17]]});
 const modified=structuredClone(report);
 modified.maps[0][0][2]='';
 await bad(modified);
 const other=client(url);
 await other('/api/begin');
 assert.equal((await other('/api/report',{},report)).json().result,'incorrect');
 assert.equal((await submit(report)).result,'accepted');
 console.log('OK',trial+1,used,nodes);
}
console.log('Maximum used:',hi);
const get=client(url),m=(await get('/api/begin')).json();
function probe(x){
 return get('/api/relay/dispatch',Object.fromEntries(m.fields.map(([name,z,o],i)=>[name,x>>i&1?o:z])));
}
for(let i=0;i<161;i++)await probe(i);
await assert.rejects(probe(161),/429/);
assert.equal((await probe(0)).h['x-graun-left'],'0');
assert.equal((await get('/api/notebook')).json()[1].length,161);
await assert.rejects(get('/.env'),/404/);
await assert.rejects(get('/server.mjs'),/404/);
await assert.rejects(get('/api/report',{},'x'.repeat(18000)),/413/);
console.log('Limit, replay, isolation, bad reports, private files and size checks OK');
