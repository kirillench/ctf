import {generate,approve} from '../server/relay.mjs';
import {reconstruct} from './solve.mjs';
const n=Number(process.argv[2]||100);
const counts=[];
for(let i=0;i<n;i++){
 const c=generate();
 const cards=c.docs.map(d=>d.leaves.map(l=>{
  l.seen=true;
  return {mask:l.mask,value:l.bits,row:[l.pattern,l.tags[0],l.check],bytes:l.tags.map(x=>parseInt(x.slice(-2),16))};
 }));
 const {nodes,report}=reconstruct({meta:c,tape:c.tape,cards});
 if(!approve(c,report))throw Error('Rejected at '+i);
 counts.push(nodes);
}
counts.sort((a,b)=>a-b);
console.log({n,min:counts[0],median:counts[n>>1],max:counts.at(-1)});
