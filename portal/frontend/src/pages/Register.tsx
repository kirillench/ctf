import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api";
import { useSession } from "../session";
import { Alert, Field } from "../components/ui";

export default function Register() {
  const { me, refresh } = useSession();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: "", password: "", password_confirm: "", accept_rules: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (me) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setErrors({});
    try {
      await api("/api/auth/register", { method: "POST", body: form });
      await refresh();
      navigate("/cabinet");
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
        <h1>Регистрация</h1>
        <p className="muted">После регистрации заполните профиль в личном кабинете — без него задания не откроются.</p>
        <Alert kind="err">{error}</Alert>
        <form onSubmit={submit} noValidate>
          <Field label="Email" required error={errors.email}>
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" />
          </Field>
          <Field label="Пароль" required error={errors.password} hint="Не короче 10 символов">
            <input type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" />
          </Field>
          <Field label="Повторите пароль" required error={errors.password_confirm}>
            <input type="password" value={form.password_confirm} onChange={(e) => setForm({ ...form, password_confirm: e.target.value })} autoComplete="new-password" />
          </Field>
          <div className={"field" + (errors.accept_rules ? " invalid" : "")}>
            <label className="check">
              <input type="checkbox" checked={form.accept_rules} onChange={(e) => setForm({ ...form, accept_rules: e.target.checked })} />
              <span>Я принимаю правила соревнования</span>
            </label>
            {errors.accept_rules && <div className="error">{errors.accept_rules}</div>}
          </div>
          <button className="btn" disabled={busy} style={{ width: "100%" }}>Зарегистрироваться</button>
        </form>
        <p className="center muted">Уже есть аккаунт? <Link to="/login">Войдите</Link></p>
      </div>
    </div>
  );
}
