import { EventTools } from "./Events";
import { useRef, useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { Alert, formatDate } from "../components/ui";
import ProfilePage from "./Profile";

import "./organizer.css";

type Row = {
  account_id: number;
  email: string;
  status: string;
  created_at: string;
  profile_status: string | null;
  full_name: string;
  nickname: string | null;
  phone: string | null;
  edu_type: string | null;
  institution: string | null;
  city: string | null;
  region: string | null;
  grade: number | null;
  ctfd_status: string | null;
};

type ResetReq = { id: number; created_at: string; status: string; contact: string; full_name: string; matched: Row | null };

type Summary = {
  total: number; pending: number;
  groups: Record<string, number>; states: Record<string, number>;
  regions: [string, number][]; days: Record<string, number>;
};
const states: Record<string, string> = { incomplete: "Не заполнен", review: "На проверке", ready: "Допущен", blocked: "Заблокирован", deleting: "Ожидает удаления" };
const actions: Record<string, string> = { new: "Новая", done: "Выполнена", rejected: "Отклонена" };
const empty = { q: "", status: "", group: "", region: "" };
const size = 25;
const message = (e: unknown) => e instanceof ApiError ? e.message : "Не удалось выполнить запрос";

function DeleteDialog({ targets, busy, onCancel, onDelete }: {
  targets: Row[]; busy: boolean; onCancel: () => void; onDelete: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [count, setCount] = useState("");
  const multiple = targets.length > 1;
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog className="org-dialog org-delete" ref={ref} aria-labelledby="delete-title"
    onCancel={e => { e.preventDefault(); if (!busy) onCancel(); }}>
    <h2 id="delete-title">{multiple ? "Удалить выбранные аккаунты?" : "Удалить участника?"}</h2>
    <ul>{targets.map(r => <li key={r.account_id}>
      <b>{r.full_name || r.nickname || "Участник № " + r.account_id}</b> · {r.email}
    </li>)}</ul>
    <p>Профили, игровые аккаунты, решения и баллы будут удалены без возможности отмены. Места в рейтинге могут измениться.</p>
    <p>Если удалён капитан, его место займёт следующий участник. Пустая команда будет удалена.</p>
    {multiple && <label>Для подтверждения введите число участников <b>{targets.length}</b>
      <input type="text" inputMode="numeric" autoComplete="off" disabled={busy}
        value={count} onChange={e => setCount(e.target.value)} />
    </label>}
    <div>
      <button className="btn secondary" disabled={busy} onClick={onCancel}>Отмена</button>
      <button className="btn danger" disabled={busy || (multiple && count.trim() !== String(targets.length))}
        onClick={onDelete}>{busy ? "Удаляем…" : "Удалить навсегда"}</button>
    </div>
  </dialog>;
}

function Analytics({ data, select }: { data: Summary; select: (region: string) => void }) {
  const peak = Math.max(1, ...Object.values(data.days));
  return <section className="org-analysis">
    <div>
      <h2>Регистрации <small>7 дней · МСК</small></h2>
      <div className="org-chart">
        {Object.entries(data.days).map(([day, count]) => <div key={day}>
          <b>{count}</b><i style={{ height: Math.max(2, 78 * count / peak) }} />
          <time dateTime={day}>{day.slice(8)}.{day.slice(5, 7)}</time>
        </div>)}
      </div>
    </div>
    <div>
      <h2>Группы</h2>
      <dl>{[["school","Школьники"],["college","Студенты колледжей"],["unknown","Без группы"]].map(([key,title]) =>
        <div key={key}><dt>{title}</dt><dd>{data.groups[key] || 0}</dd></div>)}</dl>
    </div>
    <div>
      <h2>Регионы <small>{data.regions.length}</small></h2>
      <div className="org-regions">{data.regions.length ? data.regions.map(([name, count]) =>
        <button key={name} onClick={() => select(name)}><span>{name}</span><b>{count}</b></button>
      ) : <p>Регионы пока не указаны.</p>}</div>
    </div>
  </section>;
}

export default function Admin() {
  const [analytics, setAnalytics] = useState(true);
  const [summary, setSummary] = useState<Summary>();
  const [tab, setTab] = useState<"people" | "access">("people");
  const [manual, setManual] = useState(false);
  const [filters, setFilters] = useState(empty);
  const [search, setSearch] = useState("");
  const [requestState, setRequestState] = useState("new");
  const [page, setPage] = useState(0);
  const [version, setVersion] = useState(0);
  const [rows, setRows] = useState<Row[]>([]);
  const [requests, setRequests] = useState<ResetReq[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [statsError, setStatsError] = useState("");
  const [temp, setTemp] = useState<{ who: string; password: string } | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [selected, setSelected] = useState<number[]>([]);
  const [targets, setTargets] = useState<Row[]>([]);
  const [notice, setNotice] = useState("");
  const registry = useRef<HTMLElement>(null);
  const modal = useRef<HTMLDialogElement>(null);
  const people = tab === "people";
  const refresh = () => setVersion(v => v + 1);
  const checked = rows.filter(r => selected.includes(r.account_id));

  async function remove() {
    if (busy || !targets.length) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { deleted } = await api<{ deleted: number }>("/api/admin/participants/delete", {
        method: "POST",
        body: { account_ids: targets.map(r => r.account_id), confirm_count: targets.length },
      });
      setNotice("Удалено аккаунтов — " + deleted + ".");
      setRequests([]);
    } catch (e) {
      setNotice("");
      setError(message(e) + " Проверьте обновлённый список.");
    } finally {
      setTargets([]);
      setBusy(false);
      setSelected([]);
      refresh();
      registry.current?.scrollIntoView({ block: "start" });
    }
  }

  useEffect(() => {
    let active = true;
    api<Summary>("/api/admin/overview").then(data => {
      if (active) { setSummary(data); setStatsError(""); }
    }).catch(e => { if (active) setStatsError(message(e)); });
    return () => { active = false; };
  }, [version]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setSelected([]);
    const params = new URLSearchParams(people ? filters : { status: requestState });
    params.set("offset", String(page * size));
    params.set("limit", String(size));
    const path = people ? "participants" : "password-requests";
    type Page = { rows: Row[]; total: number; manual_reset?: boolean };
    const load = async () => {
      if (people) {
        const data = await api<Page>("/api/admin/" + path + "?" + params);
        if (!active) return;
        setRows(data.rows);
        setManual(data.manual_reset ?? true);
        setTotal(data.total);
        if (!data.rows.length && page) setPage(Math.max(0, Math.ceil(data.total / size) - 1));
      } else {
        const data = await api<{ rows: ResetReq[]; total: number }>("/api/admin/" + path + "?" + params);
        if (!active) return;
        setRequests(data.rows);
        setTotal(data.total);
        if (!data.rows.length && page) setPage(0);
      }
    };
    load().catch(e => {
      if (active) { setError(message(e)); setRows([]); setRequests([]); setTotal(0); }
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [people, filters, requestState, page, version]);

  useEffect(() => { setError(""); setNotice(""); }, [people, filters, requestState, page]);

  useEffect(() => {
    if ((editing !== null || temp) && !modal.current?.open) modal.current?.showModal();
  }, [editing, temp]);

  function go(index: number) {
    setPage(index);
    registry.current?.scrollIntoView({ block: "start" });
  }
  function filter(next: Partial<typeof empty>) {
    setFilters({ ...filters, ...next });
    setPage(0);
  }

  async function perform(path: string, body?: unknown, who?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ temp_password?: string }>("/api/admin/" + path, { method: "POST", body });
      if (who && result.temp_password) setTemp({ who, password: result.temp_password });
      refresh();
    } catch (e) { setError(message(e)); registry.current?.scrollIntoView(); }
    finally { setBusy(false); }
  }

  function reset(row: Row, requestId?: number) {
    const who = row.full_name || row.email;
    if (confirm("Сбросить пароль для " + who + "? Сначала позвоните по номеру из профиля (" +
      (row.phone || "не указан") + ") и сверьте ФИО и учебное заведение.")) {
      perform("accounts/" + row.account_id + "/reset-password", { request_id: requestId ?? null }, who);
    }
  }

  function block(row: Row) {
    const blocked = row.status !== "blocked";
    const who = row.full_name || row.email;
    const reason = blocked ? prompt("Заблокировать " + who + "? Укажите причину") : "";
    if (reason === null || (!blocked && !confirm("Разблокировать " + who + "?"))) return;
    perform("accounts/" + row.account_id + "/block", { blocked, reason });
  }

  async function download() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/results", { headers: { "X-Requested-With": "portal" }, cache: "no-store" });
      if (!response.ok || !response.headers.get("content-type")?.includes("spreadsheetml")) {
        setError("Не удалось выгрузить результаты. Проверьте подключение к игре.");
        registry.current?.scrollIntoView();
        return;
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = "CyberQuest.xlsx";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    } catch (e) { setError(message(e)); registry.current?.scrollIntoView(); }
    finally { setBusy(false); }
  }

  return <div className="org">
    <header className="org-head">
      <div className="org-title"><h1>Панель организатора</h1>
        <button className="btn" disabled={busy} onClick={download}>Результаты в Excel ↓</button>
      </div>
      <Alert kind="err">{statsError}</Alert>
      {summary && <div className="org-metrics">
        {[["", "Всего участников"], ["ready", "Допущены"], ["review", "На проверке"], ["incomplete", "Не заполнены"], ["blocked", "Заблокированы"]].map(([key, title]) =>
          <button key={key} onClick={() => { setTab("people"); setSearch(""); filter({ ...empty, status: key }); go(0); }}>
            <span>{title}</span><strong>{key ? summary.states[key] || 0 : summary.total}</strong>
          </button>)}
      </div>}
    </header>
    <div className="org-inner">
      <EventTools />
      {summary && <button className="org-compact" aria-expanded={analytics} onClick={() => setAnalytics(!analytics)}>
        {analytics ? "Свернуть статистику ↑" : "Показать статистику ↓"}
      </button>}
      {summary && analytics && <Analytics data={summary} select={region => {
        setTab("people"); setSearch(""); filter({ ...empty, region }); go(0);
      }} />}
      <section ref={registry} className="org-registry">
        <div className="org-tabs">
          <button aria-pressed={people} onClick={() => { setTab("people"); setPage(0); }}>Участники</button>
          {manual && <button aria-pressed={!people} onClick={() => { setTab("access"); setPage(0); }}>
            Сброс пароля {summary?.pending ? "· " + summary.pending : ""}
          </button>}
          <button disabled={busy || loading} onClick={() => { setError(""); setNotice(""); refresh(); }}>Обновить</button>
        </div>
        <Alert kind="err">{error}</Alert>
        <div role="status"><Alert kind="ok">{notice}</Alert></div>
        {people && !!summary?.states.deleting && <p className="org-pending">
          Ожидают удаления — {summary.states.deleting}. Выберите эти аккаунты и повторите удаление.
          {" "}<button onClick={() => { setSearch(""); filter({ ...empty, status: "deleting" }); }}>Показать</button>
        </p>}
        {people ? <form className="org-filters" onSubmit={e => {
          e.preventDefault();
          const q = search.trim();
          filter({ q: /^[+()0-9 -]{10,}$/.test(q) ? q.replace(/\D/g, "").replace(/^8(?=\d{10}$)/, "7") : q });
        }}>
          <div><input type="search" aria-label="Поиск участников" placeholder="Поиск по анкетам" title="ФИО, ник, почта, телефон или школа"
            maxLength={254} value={search} onChange={e => { setSearch(e.target.value); setSelected([]); }} />
            <button type="submit">Найти</button></div>
          <select aria-label="Статус профиля" value={filters.status} onChange={e => filter({ status: e.target.value })}>
            <option value="">Все статусы</option>
            {Object.entries(states).map(([k,v]) => <option value={k} key={k}>{v}</option>)}
          </select>
          <select aria-label="Группа" value={filters.group} onChange={e => filter({ group: e.target.value })}>
            <option value="">Все группы</option><option value="school">Школьники</option><option value="college">Колледжи</option>
          </select>
          <select aria-label="Регион" value={filters.region} onChange={e => filter({ region: e.target.value })}>
            <option value="">Все регионы</option>
            {summary?.regions.map(([name]) => <option key={name}>{name}</option>)}
          </select>
        </form> : <select aria-label="Статус заявки" value={requestState} onChange={e => { setPage(0); setRequestState(e.target.value); }}>
          <option value="">Все заявки</option>
          {Object.entries(actions).map(([k,v]) => <option value={k} key={k}>{v}</option>)}
        </select>}
        <div className="org-count" role="status">{loading ? "Загрузка…" : "Найдено " + total}
          {people && Object.values(filters).some(Boolean) && <button onClick={() => { setSearch(""); filter(empty); }}>Сбросить фильтры</button>}
          {people && <small>Просмотр списка записывается в журнал.</small>}
        </div>
        {!loading && !total && !error && <p>{people ? "Нет подходящих участников." : "Заявок нет."}</p>}
        {!loading && people && !!rows.length && <div className="org-selection">
          <label><input type="checkbox" disabled={busy} checked={checked.length === rows.length}
            ref={el => { if (el) el.indeterminate = !!checked.length && checked.length < rows.length; }}
            onChange={e => setSelected(e.target.checked ? rows.map(r => r.account_id) : [])} />
            Выбрать всех на странице</label>
          {!!checked.length && <>
            <button disabled={busy} onClick={() => setSelected([])}>Снять выделение</button>
            <button className="btn danger" disabled={busy} onClick={() => setTargets(checked)}>
              Удалить выбранных ({checked.length})
            </button>
          </>}
        </div>}
        {!loading && people && !!rows.length && <div className="org-row org-labels" aria-hidden="true">
          <span>Участник</span><span>Контакты</span><span>Учёба</span><span>Статус</span><span />
        </div>}
        {!loading && people && rows.map(r => {
          const state = r.status === "active" ? r.profile_status || "incomplete" : r.status;
          const prefix = "accounts/" + r.account_id + "/";
          return <article className="org-row" data-selected={selected.includes(r.account_id)} key={r.account_id}>
            <label className="org-select"><input type="checkbox" aria-label={"Выбрать " + r.email}
              disabled={busy} checked={selected.includes(r.account_id)}
              onChange={e => setSelected(e.target.checked ? [...selected, r.account_id] : selected.filter(id => id !== r.account_id))} />
              <span><b>{r.full_name || r.nickname || "Участник № " + r.account_id}</b>
              <small>{r.nickname && "@" + r.nickname + " · "}{formatDate(r.created_at)}</small></span></label>
            <div>{r.email}<small>{r.phone}</small></div>
            <div>{r.institution || "Учёба не указана"}<small>{[r.city, r.grade && r.grade + (r.edu_type === "college" ? " курс" : " класс")].filter(Boolean).join(" · ")}</small></div>
            <div className={"org-state " + state}>{states[state]}
              {state === "ready" && r.ctfd_status !== "created" && <small>Нет связи с игрой</small>}</div>
            <details><summary>Действия</summary>
              <fieldset disabled={busy}>
                {state !== "deleting" && <>
                <button onClick={() => setEditing(r.account_id)}>Изменить профиль</button>
                {state === "review" && <button onClick={() => perform(prefix + "approve")}>Допустить</button>}
                {state === "ready" && r.ctfd_status !== "created" && <button onClick={() => perform(prefix + "sync")}>Подключить к игре</button>}
                {manual && <button onClick={() => reset(r)}>Сбросить пароль</button>}
                <button onClick={() => block(r)}>{state === "blocked" ? "Разблокировать" : "Заблокировать"}</button>
                </>}
                <button className="org-remove" onClick={() => { setError(""); setTargets([r]); }}>
                  {state === "deleting" ? "Завершить удаление" : "Удалить участника"}
                </button>
              </fieldset>
            </details>
          </article>;
        })}
        {!loading && !people && requests.map(r => <article className="org-row org-request" key={r.id}>
          <div><b>{r.full_name}</b><small>{r.contact}</small><small>{formatDate(r.created_at)}</small></div>
          <div>{r.matched ? <>{r.matched.full_name}<small>Звонить по номеру из профиля</small><b>{r.matched.phone || "Номер не указан"}</b><small>{r.matched.institution}</small></> : "Участник не найден"}</div>
          <div>{actions[r.status]}</div>
          <div>{r.status === "new" && <>
            {r.matched && <button disabled={busy} onClick={() => reset(r.matched!,r.id)}>Сбросить пароль</button>}
            <button disabled={busy} onClick={() => { if (confirm("Отклонить заявку?")) perform("password-requests/" + r.id + "/reject"); }}>Отклонить</button>
          </>}</div>
        </article>)}
        {!loading && total > size && <nav aria-label="Страницы реестра">
          <button disabled={!page} onClick={() => go(page - 1)}>Назад</button>
          {page + 1} из {Math.ceil(total / size)}
          <button disabled={(page + 1) * size >= total} onClick={() => go(page + 1)}>Далее</button>
        </nav>}
      </section>
    </div>
    {!!targets.length && <DeleteDialog targets={targets} busy={busy} onCancel={() => setTargets([])} onDelete={remove} />}
    <dialog ref={modal} className="org-dialog" aria-label={temp ? "Временный пароль" : "Редактирование профиля"}
      onClose={event => { if (event.target === event.currentTarget) { setEditing(null); setTemp(null); } }}>
      <button className="btn secondary" onClick={() => modal.current?.close()}>Закрыть</button>
      {editing !== null && <ProfilePage key={editing} accountId={editing} onSaved={refresh} />}
      {temp && <><p>Временный пароль для {temp.who}</p><code className="temp-password">{temp.password}</code>
        <p>Действует 24 часа и показывается один раз. После входа участник должен его сменить.</p></>}
    </dialog>
  </div>;
}
