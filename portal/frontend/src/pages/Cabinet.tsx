import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useSession } from "../session";
import { Alert, formatDate } from "../components/ui";

export default function Cabinet() {
  const { me } = useSession();
  const { state, pathname } = useLocation();
  const navigate = useNavigate();
  const [justRegistered] = useState(() => state?.justRegistered === true);
  useEffect(() => {
    if (state?.justRegistered) navigate(pathname, { replace: true, state: null });
  }, [navigate, pathname, state]);
  if (!me) return null;
  const c = me.competition;
  const p = me.profile;

  return (
    <>
      <section className={`cabinet-hero${justRegistered ? " cabinet-welcome" : ""}`}>
        <div className="cabinet-emblem" aria-hidden="true">
          <img src="/academy-emblem.png" alt="" width="956" height="1100" />
        </div>
        <div className="cabinet-summary">
          <h1>{justRegistered ? "Аккаунт создан" : "Личный кабинет"}</h1>
          {c.phase === "before" && <p>Начало олимпиады {formatDate(c.start)}. Задания откроются в момент старта.</p>}
          {c.phase === "running" && <p>Олимпиада идёт{c.end ? `, завершится ${formatDate(c.end)}` : ""}.</p>}
          {c.phase === "after" && <p>Олимпиада завершена {formatDate(c.end)}. Флаги больше не принимаются.</p>}
          {me.profile_status === "incomplete" && <Link to="/profile" className="btn">Заполнить профиль</Link>}
          {me.profile_status === "ready" && c.phase !== "before" &&
            <Link to="/tasks" className="btn">Перейти к заданиям</Link>}
        </div>
      </section>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Профиль участника</h2>
        {me.profile_status === "incomplete" && (
          <>
            <Alert kind="warn">Чтобы открыть задания, заполните профиль полностью.</Alert>
            <div className="progress"><div style={{ width: `${me.profile_progress}%` }} /></div>
            <p className="muted">Заполнено на {me.profile_progress}%. Не хватает: {me.profile_missing.join(", ")}.</p>
          </>
        )}
        {me.profile_status === "review" && (
          <Alert kind="warn">Профиль заполнен и ждёт проверки организаторами. После проверки откроются задания.</Alert>
        )}
        {me.profile_status === "ready" && p && (
          <>
            <Alert kind="ok">Профиль заполнен, вы допущены к заданиям.</Alert>
            <p>
              <b>{[p.last_name, p.first_name, p.middle_name].filter(Boolean).join(" ")}</b>, ник <b>{p.nickname}</b>
              <br />
              <span className="muted">
                {p.institution}, {p.edu_type === "school" ? `${p.grade} класс` : `${p.grade} курс`}, {p.city}
              </span>
            </p>
          </>
        )}
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Аккаунт</h2>
        <p className="muted">Email: {me.email}</p>
        <Link to="/password">Сменить пароль</Link>
      </div>
    </>
  );
}
