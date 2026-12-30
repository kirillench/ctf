'use strict';
const q=(s,ctx=document)=>ctx.querySelector(s);
const desk=q('#desk'), mount=q('#mount');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let request,epoch=0, draft='',lastResult=null;
let reportPending=false;

function updateReportControls(){
 const form=q('#send');
 if(!form)return;
 form.setAttribute('aria-busy',String(reportPending));
 for(const control of form.querySelectorAll('button,input,textarea'))control.disabled=reportPending;
}
const animate=(el,frames,duration,easing='cubic-bezier(.17,.79,.24,1)')=>{
 if(!el||reduced.matches)return Promise.resolve();
 return el.animate(frames,{duration,easing,fill:'none'}).finished.catch(()=>{});
};
function motion(reader,opening){
 const key=reader.dataset.key, prop=q('.item.'+key),paper=q('.paper',reader);
 const a=prop.getBoundingClientRect(), b=paper.getBoundingClientRect();
 const x=a.x+a.width/2-b.x-b.width/2;
 const y=a.y+a.height/2-b.y-b.height*.25;
 const turn=getComputedStyle(prop).getPropertyValue('--r');
 const start={transform:`translate(${x}px,${y}px) rotate(${turn}) scale(${Math.min(a.width/b.width,.86)})`,opacity:0};
 const end={transform:'translate(0,0) rotate(0) scale(1)',opacity:1};
 if(opening){
  animate(reader,[{opacity:0},{opacity:1}],235);
  return animate(paper,[start,{opacity:1,offset:.34},end],445);
 }
 animate(paper,[end,start],229,'cubic-bezier(.52,.03,.87,.55)');
 return animate(reader,[{opacity:1},{opacity:0}],225,'ease-in');
}
function prepareProp(prop){
 if(!prop || reduced.matches)return;
 if(prop.classList.contains('case')){
  const cover=q('.cover',prop);
  animate(cover,[{transform:'perspective(70em) rotateY(0)'},{transform:'perspective(70em) rotateY(-46deg)',offset:.55},{transform:'perspective(70em) rotateY(0)'}],590,'ease-in-out');
 }else if(prop.classList.contains('report')){
  animate(q('.wax',prop),[{transform:'rotate(-13deg)'},{transform:'rotate(-28deg) translateY(-.46em) scale(1.16)',offset:.4},{transform:'rotate(-13deg)'}],490);
  animate(q('.flap',prop),[{transform:'perspective(35em) rotateX(0deg)'},{transform:'perspective(35em) rotateX(39deg)',offset:.4},{transform:'perspective(35em) rotateX(0deg)'}],570,'ease-in-out');
 }
}
function displayResult(state){
 const status=q('#status');
 if(!status)return;
 status.className=state.ok?'success':'';
 status.replaceChildren();
 if(state.title){
  const stamp=document.createElement('span');stamp.className='result';stamp.textContent=state.title;
  status.append(stamp);
  animate(stamp,[{opacity:0,transform:'rotate(-10deg) scale(1.7)'},{opacity:1,transform:'rotate(-4deg) scale(.93)',offset:.75},{transform:'rotate(-4deg) scale(1)'}],310);
 }
 const message=document.createElement('code');
 message.textContent=state.message;status.append(message);
 if(Number.isInteger(state.left))q('#left').textContent=state.left;
}
function bindReport(){
 const form=q('#send'),input=q('#payload'),file=q('#file');
 input.value=draft;
 updateReportControls();
 if(lastResult)displayResult(lastResult);
 input.addEventListener('input',()=>{
  draft=input.value;lastResult=null;q('#status').replaceChildren();
 });
 file.addEventListener('change',async()=>{
  const selected=file.files[0];file.value='';if(!selected)return;
  if(selected.size>16384)return displayResult({message:'Файл превышает 16 КиБ.'});
  try{input.value=await selected.text();input.dispatchEvent(new Event('input'));}
  catch{displayResult({message:'Файл не читается.'});}
 });
 form.addEventListener('submit',async e=>{
  e.preventDefault();
  if(reportPending)return;
  const body=input.value;
  if(new Blob([body]).size>16384)return displayResult({message:'Запись превышает 16 КиБ.'});
  try{JSON.parse(body);}catch{return displayResult({message:'Нарушен формат JSON. Бланк сохранён.'});}
  const leftBefore=Number(q('#left',form).textContent);
  reportPending=true;
  updateReportControls();
  try{
   const res=await fetch('/api/report',{method:'POST',headers:{'Content-Type':'application/json'},body});
   const data=await res.json();
   if(data.result==='accepted')lastResult={ok:true,title:'Принято',message:data.flag,left:Math.max(0,leftBefore-1)};
   else if(data.result==='incorrect')lastResult={title:'Возвращено',message:'Показания не сошлись.',left:data.reportsLeft};
   else lastResult={message:res.status===429?'Бланки закончились.':res.status===428?'Срок хранения дела истёк.':res.status===413?'Запись превышает 16 КиБ.':'Ошибка передачи.'};
  }catch{lastResult={message:'Связь со штабом прервана.'};}
  finally{reportPending=false;updateReportControls();}
  displayResult(lastResult);
  if(form.isConnected)q('#status').scrollIntoView({block:'nearest',behavior:reduced.matches?'instant':'smooth'});
 });
}
function activate(){
 const reader=q('.reader');if(!reader)return;
 document.body.classList.add('reading');desk.inert=true;
 reader.scrollTop=0;q('.paper').focus({preventScroll:true});
 if(q('.turn'))q('.photoback').setAttribute('aria-hidden','true');
 if(q('.turn'))q('.turn').addEventListener('click',e=>{
  const flipped=q('.paper-photos').classList.toggle('flipped');
  e.currentTarget.setAttribute('aria-pressed',String(flipped));
  q('span',e.currentTarget).textContent=flipped?'Лицевая сторона':'Оборот';
  q('.photoface').setAttribute('aria-hidden',String(flipped));q('.photoback').setAttribute('aria-hidden',String(!flipped));
 });
 if(q('#send'))bindReport();
 motion(reader,true);
}
async function go(path,remember=true){
 const seq=++epoch;
 request?.abort();
 const old=q('.reader');
 if(path==='/'){
  if(remember && location.pathname!==path)history.pushState(null,'',path);
  if(old)await motion(old,false);
  if(seq!==epoch)return;
  mount.replaceChildren();document.body.classList.remove('reading');desk.inert=false;
  document.title='Тень в кэше';
  if(old)q('.item.'+old.dataset.key)?.focus({preventScroll:true});
  return;
 }
 request=new AbortController();
 try{
  const prop=old?null:q('.item[data-page="'+path.slice(1)+'"]');
  prepareProp(prop);
  const pause=prop&&!reduced.matches&&['/case','/report'].includes(path)?185:0;
  const [res]=await Promise.all([fetch(path,{signal:request.signal}),new Promise(done=>setTimeout(done,pause))]);
  if(!res.ok)throw Error('document');
  const doc=new DOMParser().parseFromString(await res.text(),'text/html');
  const reader=q('.reader',doc);
  if(!reader)throw Error('document');
  if(seq!==epoch)return;
  if(remember)history.pushState(null,'',path);
  mount.replaceChildren(reader);document.title=doc.title;activate();
 }catch(e){if(e.name!=='AbortError'&&seq===epoch)location.assign(path);}
}
document.addEventListener('click',e=>{
 if(e.ctrlKey||e.shiftKey||e.metaKey||e.altKey||e.button!==0)return;
 const link=e.target.closest('a[data-page]');
 if(link){e.preventDefault();go(link.pathname);return;}
 if(e.target.matches('.stage,.reader')&&!getSelection().toString())go('/');
});
document.addEventListener('keydown',e=>{
 if(!q('.reader')||e.ctrlKey||e.altKey||e.metaKey)return;
 if(e.key==='Escape'){e.preventDefault();go('/');return;}
 if(e.key==='Tab'){
  const items=Array.from(q('.reader').querySelectorAll('a,button:not(:disabled),input,textarea,summary')).filter(el=>el.getClientRects().length);
  if(e.shiftKey&&(document.activeElement===items[0]||document.activeElement===q('.paper'))){e.preventDefault();items.at(-1)?.focus();}
  else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0]?.focus();}
 }
 if(e.target.matches('input,textarea')||e.shiftKey)return;
 if(['ArrowRight','ArrowLeft'].includes(e.key)){e.preventDefault();go(q(e.key==='ArrowRight'?'.nav-next':'.nav-prev').pathname);}
});
addEventListener('popstate',()=>go(location.pathname,false));
if(q('.reader'))activate();
else if(!reduced.matches){
 document.querySelectorAll('.item .lift').forEach((el,i)=>{
  animate(el,[{opacity:0,transform:'translate(0,-14px) rotate(1.5deg) scale(1.026)'},{opacity:1,transform:'none'}],340+i*49);
 });
}
