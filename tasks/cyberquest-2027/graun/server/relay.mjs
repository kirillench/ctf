// The two stations are deliberately simulated. No intermediary or browser cache is used.
import {randomBytes,randomInt} from 'node:crypto';
export const ids=['roster','dispatch','bulletin'];
export const fields=[
 ['X-Graun-Desk','north','south'],['X-Graun-Shift','day','night'],
 ['X-Graun-Sector','east','west'],['X-Graun-Lang','ru','en'],
 ['X-Graun-Form','brief','full'],['X-Graun-Line','wire','radio'],
 ['X-Graun-Reel','white','black'],['X-Graun-Post','outer','inner'],
 ['X-Graun-Band','low','high'],['X-Graun-Unit','alpha','beta'],
 ['X-Graun-Ink','blue','red'],['X-Graun-Bell','first','last']
];
export const limit=161;
export const token=(n=12)=>randomBytes(n).toString('hex');
const pick=a=>a[randomInt(a.length)];
function sample(a,n){
 const b=[...a];
 for(let i=0;i<n;i++){let j=randomInt(i,b.length);[b[i],b[j]]=[b[j],b[i]];}
 return b.slice(0,n);
}
function makeDoc(){
 const pool=sample(fields.map((_,i)=>i),9);
 const leaves=[],taken=new Set();
 function freshTag(){
  let t;
  do{t=token(8);}while(taken.has(t));
  taken.add(t);return t;
 }
 const unused=new Set(pool);
 function branch(mask,bits,d){
  if(d===4){
   const pattern=fields.map((_,i)=>mask>>i&1?String(bits>>i&1):'-').join('');
   leaves.push({mask,bits,pattern,tags:[freshTag(),freshTag()],check:token(),seen:false});
   return;
  }
  const pos=1<<pick(unused.size?[...unused]:pool.filter(i=>!(mask>>i&1)));
  unused.delete(Math.log2(pos));
  branch(mask|pos,bits,d+1);branch(mask|pos,bits|pos,d+1);
 }
 branch(0,0,0);
 return {leaves,probes:new Map()};
}
export const resolve=(doc,x)=>doc.leaves.find(l=>(x&l.mask)===l.bits);
export function pulse(k,action,t){
 const {key,ed,force,tags}=action;
 const idx=k.rows.findIndex(row=>row[0]===key);
 let code,served=ed,stamp=t;
 if(idx===-1)code='M';
 else{
  const [,prev,at]=k.rows.splice(idx,1)[0];
  if(!force && t-at<k.ttl){
   stamp=at;served=prev;code=prev===ed?'F':'S';
  } else code=prev===ed?'R':'U';
 }
 k.rows.unshift([key,served,stamp]);
 if(k.rows.length>k.cap)k.rows.pop();
 const j=t-k.start+1;
 k.sum=(k.sum+j*j*parseInt(tags[served].slice(-2),16))%61;
 if(code!=="F")k.count[code]++;
 k.trace+=code;
 if((t+1+k.offset)%14===0 || t===125){
  const window={from:k.start,to:t,...k.count,punch:k.sum};
  k.start=t+1;k.sum=0;k.count={M:0,R:0,U:0,S:0};
  k.windows.push(window);
 }
}
function station(cap,ttl,offset){
 return {cap,ttl,offset,rows:[],trace:'',sum:0,count:{M:0,R:0,U:0,S:0},start:0,windows:[]};
}
function run(c,order,settings){
 const a=station(...settings[0],0), b=station(...settings[1],7),pos=[0,0,0];
 for(let t=0;t<126;t++){
  const i='RDB'.indexOf(order[t]);
  if(i<0||pos[i]>=42)return null;
  const r=c.events[i][pos[i]++];
  const ed=c.flips[i].filter(time=>time<=t).length%2;
  for(const k of [a,b])pulse(k,{...r,ed},t);
 }
 return [a,b];
}
export function generate(){
 const docs=ids.map(makeDoc);
 const tape=Buffer.alloc(3*42*2);
 const events=docs.map((d,i)=>{
  const hot=sample(d.leaves,4);
  return Array.from({length:42},(_,j)=>{
   const l=pick(hot),mask=(randomInt(4096)&~l.mask)|l.bits;
   const force=randomInt(6)===0;
   tape.writeUInt16LE(mask|(+force<<12)|((j%8)<<13),2*(3*j+i));
   return {key:l.pattern+':'+i,tags:l.tags,force};
  });
 });
 const flips=ids.map(()=>Array.from({length:10},(_,i)=>6+12*i+randomInt(8)));
 const c={docs,tape,events,flips,attempts:0};
 const settings=[[randomInt(4,7),randomInt(7,12)],[randomInt(7,10),randomInt(13,18)]];
 // Retain observations only. Any valid reconstruction is accepted.
 const order=sample(Array.from('R'.repeat(42)+'D'.repeat(42)+'B'.repeat(42)),126);
 const [a,b]=run(c,order,settings);
 c.logs=[a.windows,b.windows];
 return c;
}
export function approve(c,p){
 if(!p||!Array.isArray(p.maps)||p.maps.length!==3)return false;
 for(const [i,d] of c.docs.entries()){
  const m=p.maps[i];
  if(!Array.isArray(m)||m.length!==16)return false;
  const entries=new Map(m.map(row=>Array.isArray(row)?[row[0],row]:[null,null]));
  for(const l of d.leaves){
   const row=entries.get(l.pattern);
   if(!l.seen||!row||row.length!==3||row[1]!==l.tags[0]||row[2]!==l.check)return false;
  }
 }
 if(typeof p.order!=='string'||p.order.length!==126||!/^[RDB]+$/.test(p.order))return false;
 if(!Array.isArray(p.tune)||p.tune.length!==2)return false;
 for(let i=0;i<2;i++){
  const v=p.tune[i];
  if(!Array.isArray(v)||v.length!==2||!v.every(Number.isInteger)||
     v[0]<4+3*i||v[0]>6+3*i||v[1]<7+6*i||v[1]>11+6*i)return false;
 }
 const result=run(c,p.order,p.tune);
 return result!==null && Array.isArray(p.traces)&&p.traces.length===2 &&
  result.every((s,i)=>s.trace===p.traces[i] && JSON.stringify(s.windows)===JSON.stringify(c.logs[i]));
}
