import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api";
import { useSession } from "../session";
import { Alert, Field, Spinner } from "../components/ui";

export default function ChangePassword() {
  const { me, loading, refresh } = useSession();
  const navigate = useNavigate();
  const [form, setForm] = useState({ current_password: "", new_password: "", new_password_confirm: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (loading) return <Spinner />;
  if (!me) return <Navigate to="/login" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError("");
    try {
      await api("/api/me/password", { method: "POST", body: form });
      await refresh();
      navigate("/");
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        if (!Object.keys(err.fields).length) setError(err.message);
      } else setError("Ошибка сети");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="narrow">
      <div className="card">
        <h1>Смена пароля</h1>
        {me.must_change_password && <Alert kind="warn">Вы вошли с временным паролем. Задайте свой, чтобы продолжить.</Alert>}
        <Alert kind="err">{error}</Alert>
        <form onSubmit={submit} noValidate>
          <Field label={me.must_change_password ? "Временный пароль" : "Текущий пароль"} required error={errors.current_password}>
            <input type="password" value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} autoComplete="current-password" />
          </Field>
          <Field label="Новый пароль" required error={errors.new_password} hint="Не короче 10 символов">
            <input type="password" value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="Повторите новый пароль" required error={errors.new_password_confirm}>
            <input type="password" value={form.new_password_confirm} onChange={(e) => setForm({ ...form, new_password_confirm: e.target.value })} autoComplete="new-password" />
          </Field>
          <button className="btn" disabled={busy}>Сохранить</button>
        </form>
      </div>
    </div>
  );
}
