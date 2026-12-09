import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { Alert, formatDate } from "../components/ui";
import ProfilePage from "./Profile";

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

const STATUS: Record<string, string> = { incomplete: "не заполнен", review: "на проверке", ready: "допущен" };

export default function Admin() {
  const [tab, setTab] = useState<"participants" | "requests">("participants");
  const [rows, setRows] = useState<Row[]>([]);
  const [requests, setRequests] = useState<ResetReq[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [temp, setTemp] = useState<{ who: string; password: string } | null>(null);
  const [editing, setEditing] = useState<number | null>(null);

  const loadParticipants = useCallback(() => {
    api<{ rows: Row[] }>(`/api/admin/participants?q=${encodeURIComponent(q)}`)
      .then((r) => setRows(r.rows))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Ошибка сети"));
  }, [q]);

  const loadRequests = useCallback(() => {
    api<{ rows: ResetReq[] }>("/api/admin/password-requests")
      .then((r) => setRequests(r.rows))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Ошибка сети"));
  }, []);

  useEffect(() => {
    if (tab === "participants") loadParticipants();
    else loadRequests();
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  async function resetPassword(row: Row, requestId?: number) {
    if (!confirm(`Сбросить пароль участнику ${row.full_name || row.email}?\n\nСначала позвоните на номер из профиля (${row.phone ?? "не указан"}) и сверьте ФИО и учебное заведение.`)) return;
    try {
      const r = await api<{ temp_password: string }>(`/api/admin/accounts/${row.account_id}/reset-password`, {
        method: "POST",
        body: { request_id: requestId ?? null },
      });
      setTemp({ who: row.full_name || row.email, password: r.temp_password });
      loadRequests();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Ошибка сети");
    }
  }

  async function toggleBlock(row: Row) {
    const blocking = row.status !== "blocked";
    const reason = blocking ? prompt("Причина блокировки:") : "";
    if (blocking && reason === null) return;
    try {
      await api(`/api/admin/accounts/${row.account_id}/block`, { method: "POST", body: { blocked: blocking, reason } });
      loadParticipants();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Ошибка сети");
    }
  }

  async function approve(row: Row) {
    await api(`/api/admin/accounts/${row.account_id}/approve`, { method: "POST" });
    loadParticipants();
  }

  async function syncAccount(row: Row) {
    try {
      await api(`/api/admin/accounts/${row.account_id}/sync`, { method: "POST" });
      loadParticipants();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Ошибка сети");
    }
  }

  async function reject(id: number) {
    await api(`/api/admin/password-requests/${id}/reject`, { method: "POST" });
    loadRequests();
  }

  return (
    <>
      <h1>Организатору</h1>
      <div className="filters">
        <button className={tab === "participants" ? "on" : ""} onClick={() => setTab("participants")}>Участники</button>
        <button className={tab === "requests" ? "on" : ""} onClick={() => setTab("requests")}>Заявки на сброс пароля</button>
      </div>
      <Alert kind="err">{error}</Alert>
      {editing !== null && (
        <section>
          <button className="btn secondary" onClick={() => setEditing(null)}>Закрыть редактирование</button>
          <ProfilePage key={editing} accountId={editing} onSaved={loadParticipants} />
        </section>
      )}
      {temp && (
        <div className="card" style={{ marginBottom: "1rem" }}>
          <p>Временный пароль для <b>{temp.who}</b> (действует 24 часа, показывается один раз):</p>
          <div className="temp-password">{temp.password}</div>
          <p className="muted">Продиктуйте его участнику. При входе он обязан будет задать свой пароль.</p>
          <button className="btn secondary small" onClick={() => setTemp(null)}>Готово, скрыть</button>
        </div>
      )}

      {tab === "participants" && (
        <>
          <form className="flag-form" style={{ marginBottom: "1rem" }} onSubmit={(e) => { e.preventDefault(); loadParticipants(); }}>
            <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск: ФИО, почта, телефон, ник, учебное заведение" />
            <button className="btn">Найти</button>
          </form>
          <p className="muted">Найдено: {rows.length}. Просмотр списка записывается в журнал.</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Участник</th><th>Контакты</th><th>Учёба</th><th>Профиль</th><th></th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.account_id}>
                    <td>{r.full_name || <span className="muted">—</span>}<br /><span className="muted">{r.nickname}</span></td>
                    <td>{r.email}<br />{r.phone}</td>
                    <td>
                      {r.institution}
                      {r.grade && <><br /><span className="muted">{r.edu_type === "college" ? `${r.grade} курс` : `${r.grade} класс`}, {r.city}</span></>}
                    </td>
                    <td>
                      {r.status === "blocked" ? <span className="badge">заблокирован</span> : STATUS[r.profile_status ?? ""] ?? "—"}
                      <br /><span className="muted">{formatDate(r.created_at)}</span>
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button className="linkbtn" onClick={() => setEditing(r.account_id)}>Изменить профиль</button><br />
                      {r.profile_status === "ready" && r.ctfd_status !== "created" && <><button className="linkbtn" onClick={() => syncAccount(r)}>Повторить подключение к игре</button><br /></>}
                      {r.profile_status === "review" && <><button className="btn small" onClick={() => approve(r)}>Допустить</button><br /></>}
                      <button className="linkbtn" onClick={() => resetPassword(r)}>Сбросить пароль</button><br />
                      <button className="linkbtn" onClick={() => toggleBlock(r)}>{r.status === "blocked" ? "Разблокировать" : "Заблокировать"}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "requests" && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Когда</th><th>Указано в заявке</th><th>Найденный участник</th><th>Статус</th><th></th></tr>
            </thead>
            <tbody>
              {requests.length === 0 && <tr><td colSpan={5} className="muted">Заявок нет</td></tr>}
              {requests.map((r) => (
                <tr key={r.id}>
                  <td>{formatDate(r.created_at)}</td>
                  <td>{r.full_name}<br /><span className="muted">{r.contact}</span></td>
                  <td>
                    {r.matched ? (
                      <>
                        {r.matched.full_name}<br />
                        <b>Звонить: {r.matched.phone ?? "телефон не указан"}</b><br />
                        <span className="muted">{r.matched.institution}</span>
                      </>
                    ) : (
                      <span className="muted">не найден</span>
                    )}
                  </td>
                  <td>{r.status === "new" ? "новая" : r.status === "done" ? "выполнена" : "отклонена"}</td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    {r.status === "new" && r.matched && (
                      <><button className="btn small" onClick={() => resetPassword(r.matched!, r.id)}>Сбросить пароль</button><br /></>
                    )}
                    {r.status === "new" && <button className="linkbtn" onClick={() => reject(r.id)}>Отклонить</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
