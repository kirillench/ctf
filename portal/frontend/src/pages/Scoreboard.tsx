import { useEffect, useState } from "react";
import { api, ApiError } from "../api";
import { Alert, Spinner } from "../components/ui";

type Row = { place: number; name: string; score: number; me: boolean };

export default function Scoreboard() {
  const [data, setData] = useState<{ bracket: string; rows: Row[] } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ bracket: string; rows: Row[] }>("/api/scoreboard")
      .then(setData)
      .catch((e) => setError(e instanceof ApiError ? e.message : "Ошибка сети"));
  }, []);

  if (error) return <Alert kind="err">{error}</Alert>;
  if (!data) return <Spinner />;
  return (
    <>
      <header className="section-lead">
        <div><h1>Рейтинг</h1><p>{data.bracket === "school" ? "Школьники" : "Студенты колледжей"}</p></div>
        {data.rows.some(row => row.me) && <div className="score-total">
          <strong>{data.rows.find(row => row.me)?.place}</strong> ваше место
        </div>}
      </header>
      {data.rows.length === 0 ? (
        <p className="muted">Пока никто не набрал баллов.</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Место</th><th>Участник</th><th>Баллы</th></tr></thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.place} className={r.me ? "me" : ""}>
                  <td>{r.place}</td><td>{r.name}{r.me && " (вы)"}</td><td>{r.score}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
