import { useEffect, useState } from "react";
import { ApiError, type Competition } from "../api";
import { useSession } from "../session";
import "./cabinet.css";

export const date = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
});

export function isTaskOpeningError(error: unknown) {
  return error instanceof ApiError && ["tasks_hidden", "not_started"].includes(error.code);
}

function Countdown({ event, onOpen }: { event: Competition; onOpen?: () => void }) {
  const { refresh, receivedAt } = useSession();
  const [now, setNow] = useState(Date.now);
  const target = event.task_start;
  const deadline = target ? receivedAt + Date.parse(target) - Date.parse(event.server_time) : 0;
  const left = Math.max(0, Math.ceil((deadline - now) / 1000));
  const expired = left === 0;
  useEffect(() => {
    if (!deadline || expired || event.phase === "after") return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [deadline, expired, event.phase]);
  useEffect(() => {
    // Only the server can open task access.
    let active = true;
    const sync = () => refresh().then(me => {
      if (active && me?.competition.tasks_visible && me.competition.phase !== "before") onOpen?.();
    }).catch(() => undefined);
    if (onOpen) sync();
    const retry = setInterval(sync, 15000);
    return () => { active = false; clearInterval(retry); };
  }, [refresh, onOpen]);

  if (!target || !deadline || expired) return <p role="status">Ожидаем открытия заданий организатором.</p>;
  const units = [Math.floor(left / 86400), Math.floor(left / 3600) % 24, Math.floor(left / 60) % 60, left % 60];
  return <div className="mission-time">
    <span id="task-opening-title">До открытия заданий</span>
    <div role="timer">
      {units.map((value, i) => <div key={i}>
        <strong>{String(value).padStart(2, "0")}</strong>
        <span>{["дни", "часы", "минуты", "секунды"][i]}</span>
      </div>)}
    </div>
    <span>Старт · <time dateTime={target}>{date.format(new Date(target))} МСК</time></span>
  </div>;
}

export function TaskOpening({ event, onOpen }: { event: Competition; onOpen?: () => void }) {
  return <section className="task-opening" aria-label="Открытие заданий">
    <Countdown event={event} onOpen={onOpen} />
  </section>;
}
