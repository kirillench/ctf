import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api";
import { useSession } from "../session";
import { Alert, Field } from "../components/ui";

export default function Login() {
  const { me, refresh } = useSession();
  const navigate = useNavigate();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (me) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await api<{ must_change_password: boolean }>("/api/auth/login", {
        method: "POST",
        body: { login, password },
      });
      await refresh();
      navigate(r.must_change_password ? "/password" : "/");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Ошибка сети");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="narrow">
      <div className="card">
        <h1>Вход</h1>
        <Alert kind="err">{error}</Alert>
        <form onSubmit={submit}>
          <Field label="Email или телефон">
            <input type="text" value={login} onChange={(e) => setLogin(e.target.value)} autoComplete="username" required />
          </Field>
          <Field label="Пароль">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </Field>
          <button className="btn" disabled={busy} style={{ width: "100%" }}>Войти</button>
        </form>
        <p className="center"><Link to="/forgot">Забыли пароль?</Link></p>
        <p className="center muted">Нет аккаунта? <Link to="/register">Зарегистрируйтесь</Link></p>
      </div>
    </div>
  );
}
