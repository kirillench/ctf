import { Link } from "react-router-dom";
import { useSession } from "../session";
import { Alert, formatDate } from "../components/ui";

export default function Cabinet() {
  const { me } = useSession();
  if (!me) return null;
  const c = me.competition;
  const p = me.profile;

  return (
    <>
      <h1>Личный кабинет</h1>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Соревнование</h2>
        {c.phase === "before" && <p>Начнётся {formatDate(c.start)}. Задания откроются в момент старта.</p>}
        {c.phase === "running" && <p>Идёт{c.end ? `, завершится ${formatDate(c.end)}` : ""}.</p>}
        {c.phase === "after" && <p>Завершено {formatDate(c.end)}. Флаги больше не принимаются.</p>}
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Профиль участника</h2>
        {me.profile_status === "incomplete" && (
          <>
            <Alert kind="warn">Чтобы открыть задания, заполните профиль полностью.</Alert>
            <div className="progress"><div style={{ width: `${me.profile_progress}%` }} /></div>
            <p className="muted">Заполнено на {me.profile_progress}%. Не хватает: {me.profile_missing.join(", ")}.</p>
            <Link to="/profile" className="btn">Заполнить профиль</Link>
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
            {c.phase !== "before" && <Link to="/tasks" className="btn">Перейти к заданиям</Link>}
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
