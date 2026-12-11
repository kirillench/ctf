import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, type Competition } from "../api";
import { formatDate } from "../components/ui";
import SkyPlate from "../components/SkyPlate";

export default function Landing() {
  const [competition, setCompetition] = useState<Competition>();
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    api<Competition>("/api/competition").then(setCompetition).catch(() => setUnavailable(true));
  }, []);
  const dates = competition
    ? [competition.start && `С ${formatDate(competition.start)}`, competition.end && `до ${formatDate(competition.end)}`].filter(Boolean).join(" ") || "Даты уточняются"
    : unavailable ? "Расписание временно недоступно" : "Загрузка расписания…";
  return <article className="landing">
    <section className="landing-hero">
      <div className="landing-copy">
        <p className="academy-name">Военно-космическая академия<br />имени А. Ф. Можайского</p>
        <h1>Олимпиада по информационной безопасности</h1>
        <p>Индивидуальный CTF для школьников и студентов колледжей со всей России.</p>
        <Link className="btn" to="/register">Зарегистрироваться <span aria-hidden="true">→</span></Link>
      </div>
      <SkyPlate />
    </section>
    <dl className="event-facts">
      <div><dt>Расписание</dt><dd>{dates}</dd></div>
      <div><dt>Школьники</dt><dd>5–11 классы</dd></div>
      <div><dt>Студенты колледжей</dt><dd>1–4 курсы</dd></div>
    </dl>
    <section className="entry-guide"><h2>Как участвовать</h2><ol>
      <li><strong>Создайте аккаунт</strong><p>Укажите почту и придумайте пароль.</p></li>
      <li><strong>Заполните профиль</strong><p>Выберите населённый пункт и учебное заведение, укажите класс или курс.</p></li>
      <li><strong>Решайте задания</strong><p>Отправляйте найденные флаги и следите за местом в рейтинге своей группы.</p></li>
    </ol></section>
  </article>;
}
