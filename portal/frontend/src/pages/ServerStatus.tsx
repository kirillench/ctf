import { useEffect, useState } from "react";
import { api } from "../api";
import "./server-status.css";

type Space = { available: number; total: number } | null;
type Metric = "online" | "cpu" | "memory" | "disk";
type Point = { at: number } & Record<Metric, number | null>;
type Sample = {
  cpu: number | null; memory: Space; disk: Space; uptime: number | null;
  postgres: boolean; redis: boolean; ctfd: boolean; sampled_at: string;
  history: Point[]; online: number | null;
};
const time = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit", second: "2-digit",
});
const gib = (n: number) => (n / 2 ** 30).toLocaleString("ru-RU", { maximumFractionDigits: 2 });
const duration = (n: number) =>
  [n >= 86400 && Math.floor(n / 86400) + " д", Math.floor(n / 3600) % 24 + " ч", Math.floor(n / 60) % 60 + " мин"]
    .filter(Boolean).join(" ");

const titles = { online: "Участники онлайн", cpu: "Процессор", memory: "Оперативная память", disk: "Диск" };
const fmt = (n: number | null, metric: Metric) => n == null ? "—" : n.toLocaleString("ru-RU") + (metric === "online" ? "" : "%");

function Chart({ metric, points, start, end, space }: {
  metric: Metric; points: Point[]; start: number; end: number; space?: Space;
}) {
  const [picked, setPicked] = useState<number>();
  const index = points.findIndex(p => p.at === picked);
  const last = points[points.length - 1];
  const current = points[index] ?? last;
  const max = Math.max(0, ...points.map(p => p[metric] ?? 0));
  const limit = metric === "online" ? Math.max(1, Math.ceil(max * 1.1)) : 100;
  const x = (p: Point) => 100 * (p.at - start) / (end - start);
  const y = (v: number) => 95 - 90 * v / limit;
  const lines: string[][] = [];
  points.forEach((p, i) => {
    const value = p[metric];
    if (value == null) return;
    const prev = points[i - 1];
    if (!prev || prev[metric] == null || p.at - prev.at > 11000) lines.push([]);
    lines[lines.length - 1].push(x(p) + "," + y(value));
  });
  const value = current[metric];
  const label = titles[metric];
  function inspect(e: React.PointerEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const at = start + (e.clientX - rect.left) / rect.width * (end - start);
    setPicked(points.reduce((a,b) => Math.abs(a.at-at) <= Math.abs(b.at-at) ? a : b).at);
  }
  return <div className="srv-meter">
    <div>{label}<strong>{fmt(last[metric], metric)}</strong></div>
    <div className="srv-plot" role="slider" aria-label={label + ", история"} tabIndex={0}
      aria-valuemin={0} aria-valuemax={points.length - 1} aria-valuenow={index < 0 ? points.length - 1 : index}
      aria-valuetext={time.format(current.at) + " · " + fmt(value, metric)}
      onBlur={() => setPicked(undefined)} onPointerLeave={e => { if (e.pointerType === "mouse") setPicked(undefined); }}
      onKeyDown={e => {
        const i = index < 0 ? points.length - 1 : index;
        const next = { ArrowLeft:i-1, ArrowDown:i-1, ArrowRight:i+1, ArrowUp:i+1, Home:0, End:points.length-1 }[e.key];
        if (typeof next === "number") {
          e.preventDefault();
          setPicked(points[Math.max(0, Math.min(points.length - 1, next))].at);
        }
      }}
      onPointerMove={inspect} onPointerDown={inspect}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 5H100 M0 50H100 M0 95H100" stroke="var(--org-rule)" vectorEffect="non-scaling-stroke" />
        {lines.map((line,i) => <polyline key={i} points={line.join(" ")} fill="none" stroke="currentColor"
          strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />)}
      </svg>
      {value != null && <i style={{ left: x(current)+"%", top: y(value)+"%" }} />}
      {index >= 0 && <output>{time.format(current.at)} · {fmt(value, metric)}</output>}
    </div>
    <div className="srv-scale"><span>{time.format(start).slice(0,5)}</span>
      <span>{metric === "online" ? "Пик " + (lines.length ? max : "—") : "0–100%"}</span><span>Сейчас</span></div>
    <small>{last[metric] == null ? "Нет данных" : space
      ? "Доступно " + gib(space.available) + " из " + gib(space.total) + " ГиБ"
      : metric === "online" ? "За последние 60 секунд" : "Загрузка всех ядер"}</small>
  </div>;
}

export default function ServerStatus() {
  const [sample, setSample] = useState<Sample>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(true);
  const [version, setVersion] = useState(0);
  const [minutes, setMinutes] = useState(5);
  const end = sample?.history[sample.history.length - 1].at ?? Date.now();
  const start = end - minutes * 60000;
  const points = sample?.history.filter(p => p.at >= start) ?? [];
  useEffect(() => {
    let active = true;
    let request: AbortController | undefined;
    async function read() {
      if (document.hidden || request) return;
      request = new AbortController();
      const timeout = window.setTimeout(() => request?.abort(), 9000);
      setBusy(true);
      try {
        const result = await api<Sample>("/api/admin/server", { signal: request.signal });
        if (!result?.sampled_at || !result.history?.length) throw new Error();
        if (active) { setSample(result); setFailed(false); }
      } catch {
        if (active) { setFailed(true); setSample(undefined); }
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
        if (active) setBusy(false);
      }
    }
    read();
    const timer = window.setInterval(read, 5000);
    document.addEventListener("visibilitychange", read);
    return () => {
      active = false;
      request?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [version]);

  return <section className="srv" aria-labelledby="srv-title">
    <div className="srv-head">
      <h2 id="srv-title">Состояние сервера</h2>
      <button disabled={busy} aria-label="Обновить состояние сервера" onClick={() => setVersion(v => v + 1)}>
        <span>{busy && !sample ? "Обновление…" : "Обновить"}</span> ↻
      </button>
    </div>
    {failed && <p role="alert">Нет связи с мониторингом. Повторим запрос через 5 секунд.</p>}
    {sample && <>
      <div className="srv-period" role="group" aria-label="Период графиков">
        {[1,5,15].map(m => <button key={m} aria-pressed={minutes === m} onClick={() => setMinutes(m)}>{m} мин</button>)}
      </div>
      <div className="srv-meters">
        {(["online","cpu","memory","disk"] as const).map(metric => <Chart key={metric} metric={metric}
          points={points} start={start} end={end} space={metric === "memory" || metric === "disk" ? sample[metric] : null} />)}
      </div>
      <ul className="srv-services" aria-label="Доступность сервисов" aria-live="polite">
        {([["База PostgreSQL",sample.postgres],["Кеш Redis",sample.redis],["Игровой сервер CTFd",sample.ctfd]] as const)
          .map(([name, ok]) => <li key={name}>{name}<b data-ok={ok}>{ok ? "В норме" : "Сбой"}</b></li>)}
      </ul>
      <div className="srv-foot">
        {sample.uptime != null && <span>Без перезагрузки · {duration(sample.uptime)}</span>}
        <span>Замер в {time.format(new Date(sample.sampled_at))} МСК · каждые 5 с</span>
      </div>
    </>}
  </section>;
}
