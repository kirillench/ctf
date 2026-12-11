import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, type TaskSummary } from "../api";
import { Alert, Spinner } from "../components/ui";

type Filter = "unsolved" | "solved" | "all";

export default function Tasks() {
  const [tasks, setTasks] = useState<TaskSummary[] | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<Filter>("unsolved");

  useEffect(() => {
    api<{ tasks: TaskSummary[] }>("/api/tasks")
      .then((r) => setTasks(r.tasks))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Ошибка сети"));
  }, []);

  const grouped = useMemo(() => {
    const list = (tasks ?? []).filter((t) =>
      filter === "all" ? true : filter === "solved" ? t.solved : !t.solved,
    );
    const map = new Map<string, TaskSummary[]>();
    for (const t of list) map.set(t.category, [...(map.get(t.category) ?? []), t]);
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b, "ru"));
  }, [tasks, filter]);

  if (error) return <Alert kind="err">{error}</Alert>;
  if (!tasks) return <Spinner />;

  const solved = tasks.filter((t) => t.solved);
  const score = solved.reduce((s, t) => s + (t.value ?? 0), 0);

  return (
    <>
      <header className="section-lead">
        <div><h1>Задания</h1><p>Решено {solved.length} из {tasks.length}</p></div>
        <div className="score-total"><strong>{score}</strong> баллов за решения</div>
      </header>
      <div className="filters">
        {(["unsolved", "solved", "all"] as Filter[]).map((f) => (
          <button key={f} aria-pressed={filter === f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>
            {f === "unsolved" ? "Нерешённые" : f === "solved" ? "Решённые" : "Все"}
          </button>
        ))}
      </div>
      {grouped.length === 0 && (
        <p className="muted">{filter === "unsolved" && tasks.length ? "Все задания решены!" : "Заданий нет."}</p>
      )}
      {grouped.map(([category, list]) => (
        <section key={category}>
          <h2 className="category-heading">{category}
            <small>{solved.filter(task => task.category === category).length} / {tasks.filter(task => task.category === category).length} решено</small>
          </h2>
          <div className="tasks">
            {list.map((t) =>
              t.locked ? (
                <div key={t.id} className="task">
                  <div className="name">🔒 Закрыто</div>
                  <div className="meta">Откроется после решения других заданий</div>
                </div>
              ) : (
                <Link key={t.id} to={`/tasks/${t.id}`} className={"task" + (t.solved ? " solved" : "")}>
                  <div className="value">{t.value}</div>
                  <div className="name">{t.name}</div>
                  <div className="meta">
                    {t.solved ? <span className="badge ok">решено</span> : <span className="badge">не решено</span>}
                    {t.solves !== null && <> · решили: {t.solves}</>}
                  </div>
                </Link>
              ),
            )}
          </div>
        </section>
      ))}
    </>
  );
}
