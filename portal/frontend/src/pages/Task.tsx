import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import DOMPurify from "dompurify";
import { api, ApiError, type TaskDetail } from "../api";
import { Alert, Spinner } from "../components/ui";

type AttemptResult = { status: string; message: string };

export default function Task() {
  const { id } = useParams();
  const [task, setTask] = useState<TaskDetail | null>(null);
  const [error, setError] = useState("");
  const [flag, setFlag] = useState("");
  const [result, setResult] = useState<AttemptResult | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<TaskDetail>(`/api/tasks/${id}`)
      .then(setTask)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Ошибка сети"));
  }, [id]);

  useEffect(load, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!flag.trim()) return;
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

  if (error) return <><Alert kind="err">{error}</Alert><Link to="/tasks">← К заданиям</Link></>;
  if (!task) return <Spinner />;

  const attemptsLeft = task.max_attempts ? task.max_attempts - task.attempts : null;

  return (
    <>
      <p><Link to="/tasks">← К заданиям</Link></p>
      <div className="card">
        <p className="muted" style={{ margin: 0 }}>{task.category} · {task.value} баллов{task.solves !== null && ` · решили: ${task.solves}`}</p>
        <h1>{task.name} {task.solved && <span className="badge ok">решено</span>}</h1>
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
            <ul>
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
              <div key={h.id} className="card" style={{ padding: "1rem" }}>
                <b>{h.title || `Подсказка ${i + 1}`}</b>{" "}
                {h.unlocked ? (
                  <div className="description" dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(h.content ?? "") }} />
                ) : (
                  <button className="linkbtn" onClick={() => unlock(h.id, h.cost)}>
                    открыть{h.cost ? ` за ${h.cost} баллов` : ""}
                  </button>
                )}
              </div>
            ))}
          </>
        )}

        {!task.solved && task.can_submit && (
          <form className="flag-form" onSubmit={submit}>
            <input type="text" value={flag} onChange={(e) => setFlag(e.target.value)} placeholder="vka{...}" autoComplete="off" spellCheck={false} />
            <button className="btn" disabled={busy || (attemptsLeft !== null && attemptsLeft <= 0)}>Отправить</button>
          </form>
        )}
        {!task.can_submit && !task.solved && <Alert kind="warn">Соревнование завершено, флаги не принимаются.</Alert>}
        {attemptsLeft !== null && !task.solved && <p className="muted">Осталось попыток: {Math.max(attemptsLeft, 0)}</p>}
        {result && (
          <div style={{ marginTop: "1rem" }}>
            <Alert kind={result.status === "correct" ? "ok" : result.status === "incorrect" ? "err" : "warn"}>{result.message}</Alert>
          </div>
        )}
      </div>
    </>
  );
}
