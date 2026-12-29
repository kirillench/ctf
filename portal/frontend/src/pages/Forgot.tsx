import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api";
import { Alert, Field } from "../components/ui";

export default function Forgot() {
  const [form, setForm] = useState({ contact: "", last_name: "", first_name: "" });
  const [done, setDone] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ message: string }>("/api/auth/password/request", { method: "POST", body: form });
      setDone(r.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Ошибка сети");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="narrow recovery-page">
      <div className="card">
        <h1>{done ? "Заявка принята" : "Восстановление доступа"}</h1>
        {done ? (
          <>
            <p role="status">Организатор позвонит по номеру из профиля и после проверки данных сообщит временный пароль. Смените его при первом входе.</p>
            <Link to="/login">Вернуться ко входу</Link>
          </>
        ) : (
          <>
            <p className="muted">Укажите данные из профиля. Организатор позвонит вам для проверки.</p>
            <Alert kind="err">{error}</Alert>
            <form onSubmit={submit}>
              <Field label="Email или телефон" required>
                <input type="text" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} required />
              </Field>
              <div className="row">
                <Field label="Фамилия" required>
                  <input type="text" value={form.last_name} onChange={(e) => setForm({ ...form, last_name: e.target.value })} required />
                </Field>
                <Field label="Имя" required>
                  <input type="text" value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} required />
                </Field>
              </div>
              <button className="btn" disabled={busy}>Отправить заявку</button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
