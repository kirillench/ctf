import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import DOMPurify from "dompurify";
import { api, ApiError, type TaskDetail } from "../api";
import { Alert, Spinner } from "../components/ui";
import { useSession } from "../session";
import { isTaskOpeningError, TaskOpening } from "./Countdown";

import "./files.css";

type AttemptResult = { status: string; message: string };

export default function Task() {
  const { me } = useSession();
  const { id } = useParams();
  const { search } = useLocation();
  const back = { pathname: "/tasks", search };
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [error, setError] = useState("");
  const [waitingForOpening, setWaitingForOpening] = useState(false);
  const [flag, setFlag] = useState("");
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<TaskDetail>(`/api/tasks/${id}`)
      .then(task => {
        setTask(task);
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
  }, [id]);

  useEffect(load, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || !flag.trim()) return;
    setBusy(true);
    setResult(null);
    try {
      const r = await api<AttemptResult>(`/api/tasks/${id}/attempt`, { method: "POST", body: { flag } });
      setResult(r);
      if (r.status === "correct") setFlag("");
      load();
    } catch (err) {
      setResult({ status: "error", message: err instanceof ApiError ? err.message : "Ошибка сети" });
    } finally {
      setBusy(false);
    }
  }

  async function unlock(hintId: number, cost: number) {
    if (cost > 0 && !confirm(`Открыть подсказку за ${cost} баллов?`)) return;
    try {
      await api(`/api/tasks/${id}/hints/${hintId}/unlock`, { method: "POST" });
      load();
    } catch (err) {
      alert(err instanceof ApiError ? err.message : "Ошибка сети");
    }
  }

  if (waitingForOpening && me) return <TaskOpening event={me.competition} onOpen={load} />;
  if (error) return <><Alert kind="err">{error}</Alert><Link to={back}>← К заданиям</Link></>;
  if (!task) return <Spinner />;

  const attemptsLeft = task.max_attempts ? task.max_attempts - task.attempts : null;

  return (
    <article className="case-reader">
      <Link className="file-back" to={back}>← К заданиям</Link>
      <header className="file-banner">
        <div className="file-caption">Дело № {String(task.id).padStart(3, "0")} · {task.category}</div>
        <h1>{task.name}</h1>
        <div className="file-totals">
          {task.value != null && <span>Баллы <b>{task.value}</b></span>}
          {task.solves !== null && <span>Решили <b>{task.solves}</b></span>}
          {task.solved && <span className="case-stamp">Рассекречено</span>}
        </div>
      </header>
      <div className="reader-grid">
        <section>
        <h2>Командный зачёт</h2>
        <p>Старт · {task.initial} баллов. Минимум · {task.minimum} после 10 команд.</p>
        {task.podium?.map(m=><p key={m.place} className="crew-award">{["First","Second","Third"][m.place-1]} Blood · {m.name} · {m.solver} +{m.bonus}</p>)}
        {task.solver && <p>Решение вашей команды · {task.solver}</p>}
        <h2>Материалы дела</h2>
        {/* Описание пишут организаторы в CTFd; всё равно чистим HTML перед выводом */}
        <div className="description" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(task.description_html) }} />

        {task.connection_info && (
          <>
            <h2>Подключение</h2>
            <code className="block">{task.connection_info}</code>
          </>
        )}

        {task.files.length > 0 && (
          <>
            <h2>Файлы</h2>
            <ul className="file-downloads">
              {task.files.map((f) => (
                <li key={f.index}><a href={`/api/tasks/${task.id}/files/${f.index}`}>{f.name}</a></li>
              ))}
            </ul>
          </>
        )}

        {task.hints.length > 0 && (
          <>
            <h2>Подсказки</h2>
            {task.hints.map((h, i) => (
              <div key={h.id} className="case-hint">
                <b>{h.title || `Подсказка ${i + 1}`}</b>{" "}
                {h.unlocked ? (
                  <div className="description" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(h.content ?? "") }} />
                ) : (
                  <button disabled={!task.can_submit || !task.has_team} className="linkbtn" onClick={() => unlock(h.id, h.cost)}>
                    открыть{h.cost ? ` за ${h.cost} баллов` : ""}
                  </button>
                )}
              </div>
            ))}
          </>
        )}

        </section>
        <aside>
        <h2>{task.solved ? "Дело раскрыто" : "Проверка флага"}</h2>
        {task.solved && !result && <p>Задание решено.</p>}
        {!task.has_team && <p>{me?.competition.teams_locked ? "Составы зафиксированы. Обратитесь к организатору."
          : <><Link to="/cabinet">Создайте команду или вступите по приглашению</Link>, чтобы сдать ответ.</>}</p>}
        {!task.solved && task.can_submit && task.has_team && (
          <form className="flag-form" onSubmit={submit}>
            <input type="text" aria-label="Флаг" autoCapitalize="none" autoCorrect="off" value={flag} onChange={(e) => setFlag(e.target.value)} placeholder="vka{...}" autoComplete="off" spellCheck={false} />
            <button className="btn" disabled={busy || !flag.trim() || (attemptsLeft !== null && attemptsLeft <= 0)}>{busy ? "Проверяем…" : "Отправить"}</button>
          </form>
        )}
        {!task.can_submit && !task.solved && <Alert kind="warn">Соревнование завершено, флаги не принимаются.</Alert>}
        {attemptsLeft !== null && !task.solved && <p className="muted">Осталось попыток: {Math.max(attemptsLeft, 0)}</p>}
        {result && (
          <div role="status">
            <Alert kind={result.status === "correct" ? "ok" : result.status === "incorrect" ? "err" : "warn"}>{result.message}</Alert>
          </div>
        )}
        </aside>
      </div>
    </article>
  );
}
