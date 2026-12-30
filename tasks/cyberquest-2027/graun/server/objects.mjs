const star='M50 8L60 37L91 37L66 55L75 85L50 67L25 85L34 55L9 37L40 37Z';
const inkStar=`<svg viewBox="0 0 100 100" aria-hidden="true"><path fill="currentColor" d="${star}"/></svg>`;
export const crest=`<svg class="crest" viewBox="0 0 120 86" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
<path d="M37 74H83M46 74L60 28L74 74M51 56L69 56L46 74M69 56L55 43H65L51 56L74 74M51 34H69M60 28V18"/>
<path d="M48 22Q40 30 48 38M42 16Q28 30 42 44M72 22Q80 30 72 38M78 16Q92 30 78 44"/>
<path fill="currentColor" stroke="none" transform="translate(49 0) scale(.22)" d="${star}"/>
<g id="twig"><path d="M52 80Q7 70 19 21"/><path fill="currentColor" stroke="none" d="M19 30Q11 19 25 10Q25 23 19 30M17 42Q3 34 6 22Q17 31 17 42M18 45Q19 30 30 28Q29 38 18 45M21 57Q4 51 3 39Q14 44 21 57M23 58Q19 43 29 40Q31 51 23 58M34 70Q17 71 10 57Q25 61 34 70M35 69Q25 60 34 49Q41 58 35 69M50 78Q35 87 23 74Q37 74 50 78"/></g>
<use href="#twig" transform="translate(120 0) scale(-1 1)"/></svg>`;
export const seal=`<span class="seal" aria-hidden="true"><span>ГРАУН</span>${inkStar}<span>УЗЕЛ 17</span></span>`;
const clip=`<svg class="clip" viewBox="0 0 38 116" aria-hidden="true"><defs><linearGradient id="steel"><stop stop-color="#635d54"/><stop offset=".3" stop-color="#f8efdc"/><stop offset=".55" stop-color="#a59e8b"/><stop offset=".9" stop-color="#f6e8d0"/><stop offset="1" stop-color="#746553"/></linearGradient></defs><path d="M4 23V93Q4 110 19 110T34 93V16Q34 3 22 3T10 16V90Q10 100 18 100T26 90V28" stroke="url(#steel)" stroke-width="3" stroke-linecap="round" fill="none"/></svg>`;
export const route=`<svg class="route" viewBox="0 0 390 260" aria-hidden="true" fill="none" stroke="#8f291e" stroke-width="3"><path d="M80 165Q117 157 137 130T186 110T238 78L292 72" stroke-dasharray="14 6"/><path d="M51 158c9-29 63-28 55 5s-67 38-57 0q1-12 21-19M265 63c5-25 55-23 55 1s-57 34-56 4q2-16 21-21"/><path stroke-width="1.5" d="M59 177L102 148M62 149L100 174M271 53L313 76M277 77L309 48"/></svg>`;
export const picture=`<img class="tower" src="/radio-relay.webp" width="560" height="680" alt="Релейная вышка за станционным домом">`;
const folder=`<span class="leaves"></span><span class="cover">
<span class="spine"></span><span class="filelabel">${crest}<span class="agency">УПРАВЛЕНИЕ СВЯЗИ</span><span class="caseno">ДЕЛО № 17/83</span><span class="subject">Тень в кэше</span><span class="place">Граун &nbsp;·&nbsp; ноябрь 1983 г.</span></span>
<span class="emboss">СЕКРЕТНО</span><span class="tie"></span></span>`;
const photo=`<span class="print">${picture}<span class="pencil">Граун, 8.XI.83</span></span><i class="tape"></i>`;
const card=`<i class="tab t1">R</i><i class="tab t2">D</i><i class="tab t3">B</i><span class="index-card">
<span class="micro">Ф. 12 &nbsp; / &nbsp; СЛУЖБА ЛИНИЙ</span><span class="caption">Карточка узла</span>
<span class="line">Станция <em>Граун</em></span><span class="line">Тип <em>РЛ – 16</em></span>
<span class="ports">${'<i></i>'.repeat(12)}</span></span>${clip}`;
const line=w=>[w.M,w.R,w.U,w.S,w.punch].map(n=>String(n).padStart(2,"0")).join("  ");
const journal=c=>`<span class="sheet"><span class="micro">РЕГИСТРАТОР &nbsp; № 2</span>
<span class="caption">Журнал смены</span>
<span class="imprint">08.XI.83</span><span class="facsimile"><span>ТАКТ     M   R   U   S   К</span><span>000–013 ${line(c.logs[0][0])}</span><span>014–027 ${line(c.logs[0][1])}</span></span>
<span class="stub">ПОСТ А</span></span><i class="hole l"></i><i class="hole r"></i>`;
const map=`<span class="folded">${route}<span class="pin pa">А</span><span class="pin pb">Б</span><span class="legend">Посты связи</span></span>`;
const letter=`<span class="envelope"><i class="backflap"></i><i class="flap"></i><i class="wax">${inkStar}</i><span class="address">Донесение</span></span>`;
export const names={case:'Дело № 17/83',photos:'Фотоснимок',people:'Карточка узла',archive:'Журнал смены',posts:'Посты связи',report:'Донесение'};
const props={case:folder,photos:photo,people:card,archive:journal,posts:map,report:letter};
export const desk=c=>`<main id="desk" aria-label="Стол дежурного"><div class="tabletop">
${Object.entries(props).map(([id,obj])=>`<a href="/${id}" data-page="${id}" class="item ${id}" aria-label="${names[id]}"><span class="lift">${typeof obj==='function'?obj(c):obj}</span></a>`).join('')}
</div></main>`;
