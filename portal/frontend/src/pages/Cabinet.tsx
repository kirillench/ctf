import { Bulletins } from "./Events";
import { TeamPanel } from "./Teams";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api, type Competition, type TaskSummary } from "../api";
import { useSession } from "../session";
import "./cabinet.css";

const date = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
});

function Countdown({ event }: { event: Competition }) {
  const { refresh, receivedAt } = useSession();
  const [now, setNow] = useState(Date.now);
  const taskStart = event.task_start ?? event.start;
  const untilStart = event.phase === "before" || (!event.start && !!taskStart);
  const target = untilStart ? taskStart : event.end;
  const deadline = target ? receivedAt + Date.parse(target) - Date.parse(event.server_time) : 0;
  const left = Math.max(0, Math.ceil((deadline - now) / 1000));
  const expired = left === 0;
  const resync = expired && (!untilStart || !!event.start);
  useEffect(() => {
    if (!deadline || expired || event.phase === "after") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline, expired, event.phase]);
  useEffect(() => {
    if (deadline && event.phase !== "after" && resync) {
      // Only the server can advance the competition phase.
      const sync = () => refresh().catch(() => undefined);
      const first = setTimeout(sync, 500);
      const retry = setInterval(sync, 15000);
      return () => { clearTimeout(first); clearInterval(retry); };
    }
  }, [deadline, resync, event.phase, refresh]);

  if (event.phase === "after") return <p>Олимпиада завершена. Приём флагов закрыт.</p>;
  if (!target || !deadline) return null;
  if (!event.tasks_visible && (!untilStart || expired)) return <p role="status">Ожидаем открытия заданий организатором.</p>;
  if (expired) return <p role="status">Уточняем статус олимпиады…</p>;
  const units = [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
  return <div className="mission-time">
    {untilStart ? "До начала выдачи заданий" : "До окончания соревнований"}
    <div role="timer">
      {units.map((value, i) => <div key={i}>
        <strong>{String(value).padStart(2, "0")}</strong>
        <span>{["дни", "часы", "минуты", "секунды"][i]}</span>
      </div>)}
    </div>
    {untilStart && <span>Старт · <time dateTime={target}>{date.format(new Date(target))} МСК</time></span>}
  </div>;
}

type Ranking = { place: number; score: number; me: boolean }[];
type Board = { personal: Ranking; teams: Ranking; members: Ranking;
  recent: {task:number;name:string;solver:string;place:number;bonus:number}[] };

function Results({ visible }: { visible: boolean }) {
  const [board, setBoard] = useState<Board | null>();
  const [tasks, setTasks] = useState<TaskSummary[] | null>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      // Both endpoints can provision the same participant on first access.
      const list = visible ? await api<{ tasks: TaskSummary[] }>("/api/tasks").catch(() => null) : null;
      if (!active) return;
      setTasks(list?.tasks ?? null);
      const data = await api<Board>("/api/scoreboard").catch(() => null);
      if (!active) return;
      setBoard(data);
      setLoading(false);
    }
    load();
    return () => { active = false; };
  }, [attempt, visible]);
  const mine = board?.personal.find(row => row.me);
  const team = board?.teams.find(row => row.me);
  const medals = tasks?.flatMap(t => (t.podium || []).filter(m=>m.mine).map(m=>({...m,task:t.name})));
  const solved = tasks?.filter(t => t.solved).length;
  return <>
    <dl className="result-strip" aria-busy={loading}>
      <div><dt>Место команды</dt><dd>{team?.place ?? "—"}</dd></div>
      <div><dt>Личные баллы</dt><dd>{mine?.score ?? "—"}</dd></div>
      {visible && <div><dt>Решено</dt><dd>{tasks ? <>{solved}<small> / {tasks.length}</small></> : "—"}</dd></div>}
    </dl>
    {team && <p>Команда · {team.score} баллов. Ваше место в личном зачёте · {mine?.place}.</p>}
    {board?.recent?.[0] && <p role="status">Последняя награда · {["First","Second","Third"][board.recent[0].place-1]} Blood
      {" · "}{board.recent[0].name} · дело № {board.recent[0].task} · +{board.recent[0].bonus}</p>}
    {medals?.map(m=><p className="crew-award" key={m.task}>{["First","Second","Third"][m.place-1]} Blood · {m.task} · {m.solver} +{m.bonus}</p>)}
    {board && !mine && <p>В командном зачёте участвуют только игроки в составе команды.</p>}
    {((visible && tasks === null) || board === null) && <p role="status">Часть данных недоступна.</p>}
    <div className="case-links">
      <Link to="/scoreboard">Рейтинги</Link>
      <button disabled={loading} onClick={() => { setLoading(true); setAttempt(n => n + 1); }}>
        {loading ? "Обновляем…" : "Обновить"}
      </button>
    </div>
  </>;
}

export default function Cabinet() {
  const { me } = useSession();
  const { state, pathname } = useLocation();
  const navigate = useNavigate();
  const [justRegistered] = useState(() => state?.justRegistered === true);
  const [roster,setRoster] = useState(0);
  useEffect(() => {
    if (state?.justRegistered) navigate(pathname, { replace: true, state: null });
  }, [navigate, pathname, state]);
  if (!me) return null;
  const { competition: c, profile: p, profile_status: status } = me;
  const ready = status === "ready";
  const incomplete = !status || status === "incomplete";
  const name = [p?.first_name, p?.last_name].filter(Boolean).join(" ");
  const school = p?.edu_type === "school";
  const showResults = me.task_access_ready && c.phase !== "before" && p?.edu_type;
  const group = p?.edu_type ? (school ? "Школьники" : "Студенты колледжей") : "После заполнения профиля";
  const action = incomplete ? ["/profile", "Заполнить профиль"]
    : ready && !me.task_access_ready ? ["#team", "Создать команду или вступить"]
    : !showResults || !c.tasks_visible ? ["/profile", "Открыть профиль"]
    : c.phase === "after" ? ["/scoreboard", "Итоговый рейтинг"] : ["/tasks", "К заданиям"];
  return <>
    <section className={"cabinet-hero case-hero" + (justRegistered ? " cabinet-welcome" : "")}>
      <div className="cabinet-summary">
        <div className="case-brand">
          <img className="mission-mark" src="/cyberquest/VKALOGO.png" alt="Эмблема Академии" />
          <span>{justRegistered ? "Аккаунт создан" : "CyberQuest 2027"}</span>
        </div>
        <h1>{name || "Личный кабинет"}</h1>
        {p?.nickname && <p className="callsign">@{p.nickname}</p>}
        <Countdown event={c} />
        {incomplete && <p>Заполните профиль для участия в олимпиаде.</p>}
        {status === "review" && <p>Организаторы проверяют ваш профиль.</p>}
        <ul aria-label="Условия допуска к заданиям">
          <li>Профиль · {ready ? "проверен" : incomplete ? "заполните профиль" : "ожидает проверки"}</li>
          <li>Команда из 1–5 человек · {me.team_size >= 1 && me.team_size <= 5 ? `${me.team_size} чел., условие выполнено` : "создайте команду или вступите по приглашению"}</li>
        </ul>
        {ready && !me.task_access_ready && <p>{c.teams_locked
          ? "Составы уже зафиксированы. Для допуска обратитесь к организатору."
          : "Для допуска к заданиям нужна команда. Можно участвовать одному в команде из одного человека."}</p>}
        <Link className="btn" to={action[0]}>{action[1]} <span aria-hidden="true">→</span></Link>
      </div>
    </section>
    <Bulletins />
    <TeamPanel ready={ready} locked={c.teams_locked} onChange={()=>setRoster(n=>n+1)} />
    <div className="case-columns">
      <section>
        <h2>Профиль участника</h2>
        {incomplete && <>
          <p>Заполнено на {me.profile_progress}%</p>
          <div className="progress"><div style={{ width: me.profile_progress + "%" }} /></div>
          {me.profile_missing.length > 0 && <details>
            <summary>Какие поля остались</summary>
            <ul>{me.profile_missing.map(field => <li key={field}>{field}</li>)}</ul>
          </details>}
        </>}
        <dl className="case-list">
          <div><dt>Статус</dt><dd className={ready ? "admitted" : ""}>{incomplete ? "Не заполнен" : ready ? "Допущен" : "На проверке"}</dd></div>
          {p?.city && <div><dt>Город</dt><dd>{p.city}</dd></div>}
          {p?.institution && <div><dt>{school ? "Школа" : "Колледж"}</dt><dd>{p.institution}</dd></div>}
          {p?.grade && <div><dt>{school ? "Класс" : "Курс"}</dt><dd>{p.grade}</dd></div>}
          <div><dt>Почта</dt><dd>{me.email}</dd></div>
        </dl>
        <div className="case-links">
          {!incomplete && <Link to="/profile">{c.profile_locked ? "Открыть профиль" : "Изменить профиль"}</Link>}
          <Link to="/password">Сменить пароль</Link>
        </div>
      </section>
      <section>
        <h2>{c.phase === "after" ? "Итоги олимпиады" : "Олимпиада"}</h2>
        <dl className="case-list">
          <div><dt>Группа</dt><dd>{group}</dd></div>
          {c.start && <div><dt>Старт</dt><dd>{date.format(new Date(c.start))} МСК</dd></div>}
          {c.end && <div><dt>Финиш</dt><dd>{date.format(new Date(c.end))} МСК</dd></div>}
        </dl>
        {showResults ? <Results key={c.phase + roster + String(c.tasks_visible)} visible={c.tasks_visible} /> : <>
          <p>{c.phase === "before" ? "Рейтинги откроются после старта." : "Рейтинги доступны после допуска."}</p>
          <div className="case-links"><a href="/#about">Об олимпиаде</a>{c.tasks_visible && <a href="/#tasks">Категории задач</a>}</div>
        </>}
      </section>
    </div>
  </>;
}
