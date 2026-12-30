import {ids,fields,limit} from './relay.mjs';
import {desk,names,picture,crest,seal,route} from './objects.mjs';
const keys=Object.keys(names);
export const pages=['/',...keys.map(k=>'/'+k)];
const table=(heads,rows)=>`<div class="grid"><table><thead><tr>${heads.map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${rows.map(r=>'<tr>'+r.map(v=>'<td>'+v+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
const cap=(a,b)=>`<header class="cap"><span>${a}</span><span>${b}</span></header>`;
const sign=(role,name)=>`<footer class="signature"><span>${role}</span><em>${name}</em></footer>`;
const mainReport=()=>`<div class="memo-head"><div class="brand">${crest}Управление связи<br>Сектор «Граун»</div><div><span class="classification">Секретно</span><br>Начальнику узла<br>майору А. В. Орлову</div></div>
<div class="type"><h1>Рапорт</h1>
<p>В 02 ч 10 мин пост А передал в эфир распоряжение о выходе ремонтной бригады на линию. Я лично принял отмену этого распоряжения ещё до полуночи.</p>
<p>Дежурный поста Б по моей просьбе зачитал свою копию. Последняя строка у него другая. Бригада осталась в расположении части.</p>
<p>Проверил разводку. На оба поста шла одна передача. Общая лента оборвана у приёмного вала. На трёх запасных катушках уцелело по 42 записи. Счётчики опечатал в присутствии техника.</p></div>
${sign('08.XI.1983  ·  02:35','ст. л-т И. Левин')}
<div class="resolution"><span class="blue">К утру представить порядок всех 126 обращений, схемы выходов с отметками и работу обоих постов. Настройки установить по ведомостям.</span><span class="initial">Орлов</span>${seal}</div>`;
const photo=()=>`<div class="photopair">
<div class="photoface">${picture}<div class="margin-name">Северная насыпь. &nbsp;8.XI.83</div></div>
<div class="photoback"><div class="photono">СНИМОК № 4 &nbsp; / &nbsp; 17-83</div>
<p class="blue">Витя, колодку привезу в четверг. На старой все три входа разведены по-разному.</p>
<p class="blue">Прозвонил цепи. До любой лампы ровно четыре развилки, по две ветви на каждой. Ни один тумблер по пути дважды не встретился.</p>
<p class="blue">Чуть не выбросил лист сверки. Бумага пустая, а в шапке уже стоит номер второй редакции.</p>
<div class="scratch">ОТК &nbsp;·&nbsp; 304 &nbsp;·&nbsp; без замены</div>
<div class="photoinit">Н. &nbsp; 8/XI</div></div></div>
<button class="turn" type="button" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M5 8h11a6 6 0 0 1 0 12h-4M10 3L5 8l5 5"/></svg><span>Оборот</span></button>`;
const record=c=>`${cap('Форма 12  /  Служба линий','Граун  ·  РЛ-16')}<h1>Карточка узла</h1>
${table(['Вход','Адрес опроса','Учтено'],ids.map((id,i)=>['RDB'[i],'GET /api/relay/'+id,c.docs[i].probes.size+' / '+limit]))}
<p>За каждым входом закреплено 16 выходов. Каждому присвоена своя пара меток I и II. При смене редакции разводка сохраняется. Испытательный пульт выдаёт I.</p>
${table(['Бит','Линия','0','1'],fields.map((f,i)=>[i,...f]))}
<p>В отсутствие сигнала — 0. Повторный опрос того же положения в расход ленты не входит.</p>
<details><summary>Оборот карточки &nbsp;·&nbsp; учёт выдачи</summary>
<div class="carbon"><p>Открытие дела &nbsp; <code>GET /api/begin</code><br>Талон &nbsp; <code>graun_case</code> (Cookie)<br>Срок хранения &nbsp; 6 ч с последнего запроса.</p>
<p>Штамп &nbsp; <code>ETag</code> &nbsp; / &nbsp; графа сверки &nbsp; <code>If-None-Match</code><br>Допуск — одна сильная метка в двойных кавычках.</p>
<a href="/api/notebook" download="register.json">Выписка из книги опросов</a></div></details>`;
const journal=c=>`${cap('Машинный зал  /  № 2','08.XI.83  ·  II смена')}<h1>Журнал смены</h1>
<div class="slips"><a href="/api/reel.bin" download="reel.bin">Лента &nbsp;·&nbsp; 252 Б</a><a href="/api/case" download="case.json">Ведомость &nbsp;·&nbsp; JSON</a></div>
<p>Снято тремя головками в порядке R₀ D₀ B₀, R₁ D₁ B₁ … Порядок на каждой катушке сохранён. Нумерация с нуля.</p>
<div class="strip"><span>16 разрядов &nbsp; / &nbsp; младший байт первым</span><div><b>15–13</b><b>12</b><b>11–0</b></div><div><span>№ на катушке mod 8</span><span>1 = сверка</span><span>Тумблеры</span></div></div>
<h2>Смена редакций</h2><p>Исходная редакция — I. Отсчёт тактов с нуля. Каждый импульс меняет редакцию всего входа (I ↔ II) до выдачи. Один такт — одно обращение.</p>
${table(['Вход','Импульсы'],c.flips.map((arr,i)=>['RDB'[i],arr.join(' ')]))}
<div class="ledgers">${c.logs.map((log,i)=>'<section><h2>Пост '+('АБ'[i])+'</h2>'+table(['Такт','M','R','U','S','К'],log.map(w=>[w.from+'–'+w.to,w.M,w.R,w.U,w.S,w.punch]))+'</section>').join('')}</div>
<p class="blue note">На Б меняли бланк посреди смены. Ячейки не трогали.</p>`;
const manual=()=>`${cap('Выписка из формуляра','Приложение Б')}<h1>Посты связи</h1>
<div class="maphead">${route}<span class="pin pa">А</span><span class="pin pb">Б</span></div>
${table(['Пост','Ячейки','TTL, такты'],[['А','4–6','7–11'],['Б','7–9','13–17']])}
<p>Положения регуляторов утрачены. В течение смены настройки не менялись. В начале смены оба накопителя пусты.</p>
<p>Каждый пост ведёт одну очередь для трёх входов. Учёт по паре «вход, выход». Любая выдача переводит ячейку в начало очереди. При заполнении выбывает последняя.</p>
<h2>Коды регистратора</h2>
<dl><dt>M</dt><dd>Ячейки нет. Загружен действующий экземпляр.</dd>
<dt>F</dt><dd>Местная копия совпала с действующей.</dd>
<dt>S</dt><dd>Местная копия выдана в прежней редакции.</dd>
<dt>R</dt><dd>При сверке замена не потребовалась.</dd>
<dt>U</dt><dd>При сверке получена новая редакция.</dd></dl>
<p>Местная выдача разрешена до истечения TTL. При достижении TTL или по сигналу разряда 12 обязательна сверка. Возраст отсчитывается от последней загрузки либо сверки, включая R. Совпадение определяется по метке.</p>
<details><summary>Клеймо счётчика &nbsp;·&nbsp; К</summary>
<div class="carbon"><p>К = Σ (j² × b) mod 61</p><p>j — строка текущей ведомости, начиная с 1. b — последний байт метки выданного экземпляра, две шестнадцатеричные цифры. Пробивка по всем выдачам. При смене бланка обнуляются только счётчики.</p></div></details>`;
const report=c=>`${cap('Узел «Граун»  /  Исх. 17-83','В штаб')}<h1>Донесение</h1>
<form id="send"><label for="payload">Машинная запись</label><textarea id="payload" required spellcheck="false" maxlength="16384" autocapitalize="off" autocomplete="off"></textarea>
<div class="controls"><label class="attach">Вложить файл<input type="file" id="file" accept=".json,application/json,text/plain"></label><button class="send" type="submit">Передать</button></div>
<output id="status" role="status" aria-live="polite"></output>
<p class="stock">Остаток бланков &nbsp; <b id="left">${30-c.attempts}</b></p></form>
<details><summary>Приложение &nbsp;·&nbsp; форма передачи</summary>
<div class="carbon"><p>POST /api/report<br>application/json &nbsp;·&nbsp; до 16 КиБ</p>
<p><b>maps</b> — три массива по 16 записей. Входы R, D, B. Запись — массив из трёх строк в порядке «схема выхода», «метка I без HTTP-кавычек», «X-Graun-Check». Схема слева направо от бита 0 до 11. Положения 0 и 1, незадействованные линии обозначаются знаком «-».</p>
<p><b>order</b> — строка из 126 знаков. R, D, B обозначают очередную запись соответствующей катушки.</p>
<p><b>tune</b> — две пары целых чисел [ячейки, TTL] в одном массиве, сначала А, затем Б.</p>
<p><b>traces</b> — массив из двух строк по 126 кодов выдачи в порядке А, Б. Только заглавные латинские буквы без пробелов.</p></div></details>`;
const contents={case:mainReport,photos:photo,people:record,archive:journal,posts:manual,report};
const icons={prev:'M14 4l-8 8 8 8',next:'M10 4l8 8-8 8',close:'M5 5l14 14M19 5L5 19'};
function nav(name,page,label){
 return `<a class="nav-${name}" href="/${page}" data-page="${page}" aria-label="${label}" title="${label}"><svg width="26" height="26" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" fill="none" aria-hidden="true"><path d="${icons[name]}"/></svg></a>`;
}
export function html(path,c){
 const key=path.slice(1), n=keys.indexOf(key), prev=keys[(n+5)%6], next=keys[(n+1)%6];
 const doc=key?`<section class="reader" role="dialog" aria-modal="true" aria-label="${names[key]}" data-key="${key}">
 <nav class="rail" aria-label="Материалы дела">${nav('prev',prev,names[prev])}<span>0${n+1} / 06</span>${nav('next',next,names[next])}${nav('close','','На стол')}</nav>
 <div class="stage"><article tabindex="-1" class="paper paper-${key}">${contents[key](c)}</article></div></section>`:'';
 return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#20130e"><title>${key?names[key]+' · ':''}Тень в кэше</title><link rel="icon" href="/case-icon.png"><link rel="stylesheet" href="/paper.css"><script defer src="/desk.js"></script></head><body${key?' class="reading"':''}>${desk(c)}<div id="mount">${doc}</div></body></html>`;
}
