import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Medal } from "../api";
import { useSession } from "../session";
import { Spinner } from "../components/ui";
import "./ranking.css";

type Row = { place: number; name: string; score: number; bonus: number; team: string | null; me: boolean };
const modes = { teams: "Команды", personal: "Личный зачёт", members: "Моя команда" };
type Board = Record<keyof typeof modes, Row[]> & {recent: (Medal & {task:number})[]};
const pageSize = 50;
const number = new Intl.NumberFormat("ru-RU");

export default function Scoreboard() {
  const { me } = useSession();
  const [mode,setMode] = useState<keyof typeof modes>("teams");
  const [data, setData] = useState<Board | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [request, setRequest] = useState(0);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const current = useRef<HTMLTableRowElement>(null);
  const tools = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    api<Board>("/api/scoreboard").then(board => {
      if (!active) return;
      setData(board);
      setError("");
    }).catch(e => {
      if (active) setError(e instanceof ApiError ? e.message : "Ошибка сети");
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [request]);

  const rows = data?.[mode] ?? [];
  const myIndex = rows.findIndex(r => r.me);
  const mine = rows[myIndex];
  const above = rows[myIndex - 1];
  const text = query.trim().toLowerCase();
  const matches = text ? rows.filter(r => r.name.toLowerCase().includes(text)) : rows;
  const pages = Math.ceil(matches.length / pageSize);
  const index = Math.max(0, Math.min(page, pages - 1));
  const shown = matches.slice(index * pageSize, (index + 1) * pageSize);

  function jump(target: number, personal = false) {
    if (personal) setQuery("");
    setPage(target);
    requestAnimationFrame(() => {
      const element = personal ? current.current : tools.current;
      element?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: personal ? "center" : "start" });
    });
  }

  if (!data && busy) return <Spinner />;
  const refresh = <button type="button" className="rank-update" disabled={busy}
    onClick={() => { setBusy(true); setRequest(n => n + 1); }}>{busy ? "Обновляем…" : "Обновить"}</button>;
  return <div className="rank-book">
    <header className="rank-heading">
      <div className="rank-group">{me?.competition.phase === "after" ? "Итоги олимпиады" : "CyberQuest 2027"}</div>
      <h1>{modes[mode]}</h1>
      {mine ? <dl>
        <div><dt>Ваше место</dt><dd>{mine.place}</dd></div>
        <div><dt>Баллы</dt><dd>{number.format(mine.score)}</dd></div>
        {above && <div><dt>Разрыв с № {above.place}</dt><dd>{number.format(above.score - mine.score)}</dd></div>}
      </dl> : !!rows.length && <p>Вашего результата пока нет в таблице.</p>}
    </header>
    <section className="rank-content" aria-label="Результаты">
      <div className="crew-tabs" role="group" aria-label="Зачёт">
        {(Object.keys(modes) as (keyof typeof modes)[]).map(k=><button key={k} aria-pressed={mode===k}
          onClick={()=>{setMode(k);setPage(0);setQuery("");}}>{modes[k]}</button>)}
      </div>
      {!!data?.recent.length && <details className="crew-recent" open>
        <summary>Последние награды</summary>
        {data.recent.map(r=><p key={r.task+"-"+r.place}>Дело № {r.task} · {["First","Second","Third"][r.place-1]} Blood · {r.name} · {r.solver} +{r.bonus}</p>)}
      </details>}
      <div ref={tools} className="rank-tools" tabIndex={-1}>
        {!!rows.length && <>
          <input type="search" aria-label="Поиск" placeholder={mode==="teams" ? "Поиск по команде" : "Поиск по никнейму"}
            value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />
          {mine && <button className="btn" onClick={() => jump(Math.floor(myIndex / pageSize), true)}>Моё место</button>}
        </>}
        {refresh}
      </div>
      {error && <p role="alert">{error}{data && " Показаны предыдущие результаты."}</p>}
      {data && !rows.length && <p>{mode==="members" ? "Вступите в команду в личном кабинете." : "Результатов пока нет."}</p>}
      {!!rows.length && <>
        <p className="rank-count" role="status">{text ? "Найдено" : "В рейтинге"} {matches.length}</p>
        {!matches.length ? <p>Нет совпадений. <button className="linkbtn" onClick={() => setQuery("")}>Сбросить поиск</button></p> :
          <table aria-label="Рейтинг участников">
            <thead><tr><th scope="col">Место</th><th scope="col">{mode==="teams" ? "Команда" : "Участник"}</th><th scope="col">Баллы</th></tr></thead>
            <tbody>{shown.map(row => (
              <tr key={row.place} ref={row.me ? current : undefined} tabIndex={row.me ? -1 : undefined}
                className={row.me ? "rank-self" : undefined}>
                <td><span className={row.place <= 3 ? "leader rank-" + row.place : undefined}>{row.place}</span></td>
                <td>{row.name}{row.me && <strong>Вы</strong>}{mode==="personal" && <small className="crew-sub">{row.team}</small>}
                  {row.bonus>0 && <small className="crew-sub">Включая бонус +{row.bonus}</small>}</td>
                <td>{number.format(row.score)}</td>
              </tr>
            ))}</tbody>
          </table>}
        {pages > 1 && <nav aria-label="Страницы рейтинга">
          <button disabled={!index} onClick={() => jump(index - 1)}>Назад</button>
          <span>{index + 1} из {pages}</span>
          <button disabled={index + 1 === pages} onClick={() => jump(index + 1)}>Далее</button>
        </nav>}
      </>}
    </section>
  </div>;
}
