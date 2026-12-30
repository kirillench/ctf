import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, ApiError, type TaskSummary } from "../api";
import { Alert, Spinner } from "../components/ui";
import { useSession } from "../session";
import { isTaskOpeningError, TaskOpening } from "./Countdown";
import "./files.css";

const plural = new Intl.PluralRules("ru");
function points(value: number) {
  const form = plural.select(value);
  return form === "one" ? "балл" : form === "few" ? "балла" : "баллов";
}

const filters = { all: "Все", unsolved: "Нерешённые", solved: "Решённые" };

export default function Tasks() {
  const { me } = useSession();
  const [tasks, setTasks] = useState<TaskSummary[] | null>(null);
  const [error, setError] = useState("");
  const [waitingForOpening, setWaitingForOpening] = useState(false);
  const [hasTeam,setHasTeam] = useState(false);
  const [rates,setRates] = useState<number[]>([]);
  const [params, setParams] = useSearchParams();
  const status = params.get("status");
  const filter = status === "solved" || status === "unsolved" ? status : "all";
  const category = params.get("category") ?? "";

  const load = useCallback(() => {
    api<{ tasks: TaskSummary[]; has_team:boolean; rates:number[] }>("/api/tasks")
      .then(r => {
        setTasks(r.tasks);
        setHasTeam(r.has_team);
        setRates(r.rates);
        setWaitingForOpening(false);
        setError("");
      })
      .catch(e => {
        if (isTaskOpeningError(e)) {
          setWaitingForOpening(true);
          return;
        }
        setWaitingForOpening(false);
        setError(e instanceof ApiError ? e.message : "Ошибка сети");
      });
  }, []);
  useEffect(load, [load]);

  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  }

  if (waitingForOpening && me) return <TaskOpening event={me.competition} onOpen={load} />;
  if (error) return <Alert kind="err">{error}</Alert>;
  if (!tasks) return <Spinner />;
  const solved = tasks.filter(t => t.solved);
  const score = solved.reduce((sum, t) => sum + (t.value ?? 0) + (t.bonus || 0), 0);
  const groups = new Map<string, TaskSummary[]>();
  for (const t of tasks) {
    if (!groups.has(t.category)) groups.set(t.category, []);
    groups.get(t.category)!.push(t);
  }
  const names = [...groups.keys()].sort((a, b) => a.localeCompare(b, "ru"));
  const visible = names.filter(name => !category || name === category).map(name => {
    const all = groups.get(name)!;
    const items = all.filter(t => filter === "all" || t.solved === (filter === "solved"));
    return { name, items, count: all.length, done: all.filter(t => t.solved).length };
  }).filter(group => group.items.length);

  return <div className="file-index">
    <header className="file-banner">
      <div className="file-caption">Операция «Холодная война»</div>
      <h1>Архив заданий</h1>
      <div className="file-totals">
        <span>Решено <b>{solved.length} из {tasks.length}</b></span>
        <span>Баллы за решения <b>{score}</b></span>
      </div>
    </header>
    <div className="file-shelves">
      {!hasTeam && <p>{me?.competition.teams_locked ? "Составы зафиксированы. Для участия обратитесь к организатору."
        : <>Для сдачи ответов <Link to="/cabinet">создайте команду или примите приглашение</Link>.</>}</p>}
      <p>Цена снижается для всех до 50% к десятой команде. Первые три команды получают бонусы {rates.join("% · ")}% от стартовой цены.</p>
      <div className="file-tools">
        <div role="group" aria-label="Статус задания">
          {Object.entries(filters).map(([key, label]) => <button key={key} type="button"
            aria-pressed={filter === key} onClick={() => change("status", key === "all" ? "" : key)}>{label}</button>)}
        </div>
        <select aria-label="Категория" value={category} onChange={e => change("category", e.target.value)}>
          <option value="">Все категории</option>
          {names.map(name => <option key={name}>{name}</option>)}
        </select>
      </div>
      {!visible.length && <p role="status">
        {!tasks.length ? "Заданий пока нет." : filter === "unsolved" && !category ? "Все задания решены!" : "Нет заданий с такими фильтрами."}
        {!!tasks.length && <button className="linkbtn" onClick={() => setParams({}, { replace: true })}>Показать все</button>}
      </p>}
      {visible.map(({ name, items, count, done }) => <section key={name}>
        <h2>{name}<small>{done} / {count} решено</small></h2>
        <div className="file-grid">
          {items.map(t => t.locked ?
            <div className="case-file sealed" key={t.id}>
              <span className="file-tab">Закрыто</span>
              <strong>Доступ ограничен</strong>
              <span>Откроется после решения других заданий</span>
            </div> :
            <Link key={t.id} to={{ pathname: "/tasks/" + t.id, search: params.toString() }}
              className={"case-file" + (t.solved ? " cleared" : "")}>
              <span className="file-tab">Дело № {String(t.id).padStart(3, "0")}</span>
              <strong>{t.name}</strong>
              {!!t.podium?.length && <span className="crew-award">First Blood · {t.podium[0].name}</span>}
              {!!t.bonus && <span>Бонус команды +{t.bonus}</span>}
              <span className="file-data">{t.value != null && <b>{t.value} {points(t.value)}</b>}{t.solves != null && <span>Решили {t.solves}</span>}</span>
              {t.solved ? <span className="case-stamp">Рассекречено</span> : <span className="file-open">Открыть <span aria-hidden="true">→</span></span>}
            </Link>)}
        </div>
      </section>)}
    </div>
  </div>;
}
