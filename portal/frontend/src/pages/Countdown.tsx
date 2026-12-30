import { useEffect, useState } from "react";
import type { Competition } from "../api";
import { useSession } from "../session";
import "./cabinet.css";

export const date = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
});

export function Countdown({ event, openingOnly = false }: { event: Competition; openingOnly?: boolean }) {
  const { refresh, receivedAt } = useSession();
  const [now, setNow] = useState(Date.now);
  const untilStart = openingOnly || event.phase === "before" || (!event.start && !!event.task_start);
  const target = untilStart ? event.task_start : event.end;
  const deadline = target ? receivedAt + Date.parse(target) - Date.parse(event.server_time) : 0;
  const left = Math.max(0, Math.ceil((deadline - now) / 1000));
  const expired = left === 0;
  const resync = openingOnly || (!!deadline && event.phase !== "after" && expired && (!untilStart || !!event.start));
  useEffect(() => {
    if (!deadline || expired || event.phase === "after") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline, expired, event.phase]);
  useEffect(() => {
    if (!resync) return;
    // Only the server can open task access.
    const sync = () => refresh().catch(() => undefined);
    const retry = setInterval(sync, 15000);
    return () => clearInterval(retry);
  }, [resync, refresh]);

  if (!openingOnly && event.phase === "after") return <p>Олимпиада завершена. Приём флагов закрыт.</p>;
  if ((openingOnly || !event.tasks_visible) && (!untilStart || expired)) return <p role="status">Ожидаем открытия заданий организатором.</p>;
  if (!target || !deadline) return null;
  if (expired) return <p role="status">Уточняем статус олимпиады…</p>;
  const units = [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
  return <div className="mission-time">
    {untilStart ? "До открытия заданий" : "До окончания соревнований"}
    <div role="timer">
      {units.map((value, i) => <div key={i}>
        <strong>{String(value).padStart(2, "0")}</strong>
        <span>{["дни", "часы", "минуты", "секунды"][i]}</span>
      </div>)}
    </div>
    {untilStart && <span>Старт · <time dateTime={target}>{date.format(new Date(target))} МСК</time></span>}
  </div>;
}

export function TaskOpening({ event }: { event: Competition }) {
  return <section aria-labelledby="task-opening-title">
    <h1 id="task-opening-title">Задания</h1>
    <Countdown event={event} openingOnly />
  </section>;
}
