import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type Competition } from "../api";
import { useSession } from "../session";
import ServerStatus from "./ServerStatus";
import { TeamRules } from "./Teams";
import "./events.css";

type Schedule = Competition & { version: number };
type Post = { id: number; title: string; body: string; version: number; published_at: string | null };
const blank: Post = { id: 0, version: 0, title: "", body: "", published_at: null };
const format = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const stamp = (value: string) => format.format(new Date(value)) + " МСК";
const moscowInput = (iso: string | null) => iso ? new Date(Date.parse(iso) + 10800000).toISOString().slice(0,16) : "";
const errorText = (e: unknown) => e instanceof ApiError ? e.message : "Ошибка сети. Повторите попытку.";

function ScheduleEditor() {
  const [event, setEvent] = useState<Schedule>();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  function accept(data: Schedule) {
    setEvent(data);
    setStart(moscowInput(data.start));
    setEnd(moscowInput(data.end));
    setVisible(data.tasks_visible);
  }
  useEffect(() => {
    api<Schedule>("/api/competition").then(accept).catch(e => setError(errorText(e)));
  }, []);

  const changed = event && (start !== moscowInput(event.start) || end !== moscowInput(event.end) || visible !== event.tasks_visible);
  const invalid = !!start && !!end && start >= end;
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!event || !changed || busy || invalid) return;
    const iso = (value: string) => value ? value + ":00+03:00" : null;
    const from = start === moscowInput(event.start) ? event.start : iso(start);
    const until = end === moscowInput(event.end) ? event.end : iso(end);
    const warning = until && Date.parse(until) <= Date.now() ? "Приём флагов сразу закроется."
      : from && Date.parse(from) > Date.now() ? "До старта задания и рейтинг будут недоступны."
      : visible ? "Допущенные участники смогут отправлять флаги сразу." : "Отправка флагов будет закрыта.";
    if (!confirm(["Изменить расписание для всех участников?", from ? "Старт " + stamp(from) : "Без ограничения по старту",
      until ? "Финиш " + stamp(until) : "Без ограничения по финишу",
      visible ? "Раздел заданий включён." : "Задания скрыты.", warning].join("\n"))) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      accept(await api<Schedule>("/api/admin/schedule", { method: "PUT", body: { start: from, end: until, tasks_visible: visible, version: event.version } }));
      setSaved(true);
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  return <form onSubmit={save} className="event-editor">
    <h2>Расписание олимпиады</h2>
    <p>Время московское (UTC+3). Пустое поле снимает ограничение. Срок регистрации задаётся отдельно.</p>
    {event && <>
      <div className="date-pair">
        <label>Старт · МСК<input type="datetime-local" value={start} min="2000-01-01T00:00" max="2099-12-31T23:59"
          onChange={e => setStart(e.target.value)} disabled={busy} /></label>
        <label>Финиш · МСК<input type="datetime-local" value={end} min="2000-01-01T00:00" max="2099-12-31T23:59"
          onChange={e => setEnd(e.target.value)} disabled={busy} /></label>
      </div>
      <label className="event-visibility"><input type="checkbox" checked={visible} disabled={busy}
        onChange={e => setVisible(e.target.checked)} /> Показывать задания участникам</label>
      <p>Скрытые задания недоступны даже по прямой ссылке. Решения сохраняются. До старта закрыты задания и рейтинг.</p>
      <p>Составы команд фиксируются в момент старта. Если старт не задан, их можно менять до финиша. Таймер в кабинете сначала показывает время до начала решения заданий, затем до финиша.</p>
      {invalid && <p role="alert">Финиш должен быть позже старта.</p>}
      <div className="event-actions">
        <button className="btn" disabled={!changed || busy || invalid}>Сохранить расписание</button>
        {changed && <button type="button" disabled={busy} onClick={() => { accept(event); setError(""); setSaved(false); }}>Отменить изменения</button>}
      </div>
      {saved && !changed && <p role="status">Расписание сохранено</p>}
    </>}
    {error && <p role="alert">{error}</p>}
  </form>;
}

function PostsEditor() {
  const [items, setItems] = useState<Post[]>();
  const [draft, setDraft] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    api<Post[]>("/api/admin/announcements").then(setItems).catch(e => setError(errorText(e)));
  }, []);
  const original = items?.find(item => item.id === draft.id) ?? blank;
  const changed = original.title !== draft.title || original.body !== draft.body;
  const valid = draft.title.trim() && draft.body.trim();
  function edit(item: Post) {
    if (changed && !confirm("Закрыть несохранённый текст?")) return;
    setDraft(item);
    setNotice("");
    setError("");
    document.getElementById("post-title")?.focus();
  }
  async function save(published: boolean) {
    if (busy || !valid) return;
    if (published && !confirm("Опубликовать «" + draft.title.trim() + "» в кабинетах всех участников?")) return;
    if (!published && draft.published_at && !confirm("Снять объявление с публикации и сохранить текст в черновиках?")) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await api<Post>("/api/admin/announcements" + (draft.id ? "/" + draft.id : ""), {
        method: draft.id ? "PUT" : "POST",
        body: { title: draft.title, body: draft.body, published, version: draft.version },
      });
      setItems(previous => [result, ...(previous ?? []).filter(post => post.id !== result.id)]);
      setDraft(blank);
      setNotice(published ? "Опубликовано для всех участников" : "Сохранено в черновиках");
    } catch (e) { setError(errorText(e)); }
    finally { setBusy(false); }
  }
  return <div className="event-editor posts-editor">
    <section>
      <h2>{draft.id ? "Редактирование" : "Новое объявление"}</h2>
      <label>Заголовок<input type="text" id="post-title" maxLength={120} value={draft.title} disabled={busy}
        onChange={e => { setNotice(""); setDraft({ ...draft, title: e.target.value }); }} /></label>
      <label>Текст для участников<textarea rows={5} maxLength={3000} value={draft.body} disabled={busy}
        onChange={e => { setNotice(""); setDraft({ ...draft, body: e.target.value }); }} /></label>
      <small>{draft.body.length} / 3000</small>
      <div className="event-actions">
        <button className="btn" disabled={!items || busy || !valid || (!!draft.published_at && !changed)}
          onClick={() => save(true)}>{draft.published_at ? "Обновить публикацию" : "Опубликовать"}</button>
        <button disabled={!items || busy || !valid || (!draft.published_at && !changed)}
          onClick={() => save(false)}>{draft.published_at ? "Снять с публикации" : "В черновики"}</button>
        {!!draft.id && <button disabled={busy} onClick={() => edit(blank)}>Отмена</button>}
      </div>
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
    <section><h2>Объявления</h2>
      {items?.length === 0 && <p>Здесь появятся публикации и черновики.</p>}
      <div className="post-list">{items?.map(item => <article key={item.id}>
        <small>{item.published_at ? stamp(item.published_at) : "Черновик"}</small>
        <h3>{item.title}</h3>
        <p>{item.body}</p>
        <button disabled={busy} onClick={() => edit(item)}>Изменить</button>
      </article>)}</div>
    </section>
  </div>;
}

export function EventTools() {
  const [view, setView] = useState("");
  const toggle = (id: string) => setView(view === id ? "" : id);
  return <section className="event-tools" aria-label="Управление олимпиадой">
    <div className="event-switch">
      <button aria-expanded={view === "time"} aria-controls="event-time" onClick={() => toggle("time")}>Расписание</button>
      <button aria-expanded={view === "posts"} aria-controls="event-posts" onClick={() => toggle("posts")}>Объявления</button>
      <button aria-expanded={view === "server"} aria-controls="event-server" onClick={() => toggle("server")}>Сервер</button>
      <button aria-expanded={view === "teams"} aria-controls="event-teams" onClick={() => toggle("teams")}>Команды</button>
    </div>
    <div id="event-time" hidden={view !== "time"}><ScheduleEditor /></div>
    <div id="event-posts" hidden={view !== "posts"}><PostsEditor /></div>
    <div id="event-server" hidden={view !== "server"}>{view === "server" && <ServerStatus />}</div>
    <div id="event-teams" hidden={view !== "teams"}>{view === "teams" && <TeamRules />}</div>
  </section>;
}

export function Bulletins() {
  const { me, refresh } = useSession();
  const [items, setItems] = useState<Post[]>([]);
  const [failed, setFailed] = useState(false);
  const current = me?.competition;
  useEffect(() => {
    let active = true;
    let loading = false;
    async function read() {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const feed = await api<{ items: Post[]; competition: Competition }>("/api/announcements");
        if (!active) return;
        setItems(feed.items);
        setFailed(false);
        const event = feed.competition;
        if (event.phase !== current?.phase || event.start !== current?.start || event.end !== current?.end
            || event.tasks_visible !== current?.tasks_visible || event.task_start !== current?.task_start) await refresh();
      } catch { if (active) setFailed(true); }
      finally { loading = false; }
    }
    read();
    const timer = setInterval(read, 60000);
    document.addEventListener("visibilitychange", read);
    return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", read); };
  }, [current?.phase, current?.start, current?.end, current?.tasks_visible, current?.task_start, refresh]);

  if (!items.length && !failed) return null;
  return <section className="bulletins">
    <h2>Объявления организаторов</h2>
    {failed && <p role="status">Не удалось обновить объявления. Повторим через минуту.</p>}
    {items.map((item, index) => <details key={item.id + ":" + item.version} open={index === 0}>
      <summary>{item.title}<small>{stamp(item.published_at!)}</small></summary>
      <p>{item.body}</p>
    </details>)}
  </section>;
}
