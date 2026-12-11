import { useState, type FormEvent } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api";
import { Alert, Field } from "../components/ui";
import SkyPlate from "../components/SkyPlate";
import { useSession } from "../session";

export function AuthLayout() {
  const { pathname } = useLocation();
  return <section className="auth-layout">
    <SkyPlate />
    <div className="auth-paper">
      <h1>Личный кабинет</h1>
      <nav className="auth-switch" aria-label="Доступ к кабинету" data-register={pathname === "/register"}>
        <NavLink to="/login" end>Вход</NavLink>
        <NavLink to="/register" end>Регистрация</NavLink>
      </nav>
      <Outlet />
    </div>
  </section>;
}

export default function AuthForm({ mode }: { mode: "login" | "register" }) {
  const register = mode === "register";
  const { me, refresh } = useSession();
  const navigate = useNavigate();
  const [identity, setIdentity] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (me && !busy) return <Navigate to="/" replace />;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (register && password !== confirmation) {
      setErrors({ password_confirm: "Пароли не совпадают" });
      document.getElementById("password-confirm")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    setErrors({});
    try {
      if (register) {
        await api("/api/auth/register", { method: "POST",
          body: { email: identity, password, password_confirm: confirmation, accept_rules: consent } });
        await refresh();
        navigate("/cabinet", { replace: true, state: { justRegistered: true } });
      } else {
        const result = await api<{ must_change_password: boolean }>("/api/auth/login", {
          method: "POST", body: { login: identity, password }
        });
        await refresh();
        navigate(result.must_change_password ? "/password" : "/", { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        if (!Object.keys(err.fields).length) setError(err.message);
      } else setError("Ошибка сети");
    } finally { setBusy(false); }
  }

  return <form className="access-form" onSubmit={submit} aria-label={register ? "Регистрация" : "Вход"}>
    <Alert kind="err">{error}</Alert>
    <Field label={register ? "Электронная почта" : "Почта или телефон"} inputId="identity" error={errors.email}>
      <input type={register ? "email" : "text"} autoComplete={register ? "email" : "username"}
        required maxLength={register ? 254 : undefined} value={identity} onChange={event => setIdentity(event.target.value)} />
    </Field>
    <Field label="Пароль" inputId="password" error={errors.password} hint={register ? "Минимум 10 символов" : undefined}>
      <input type="password" required minLength={register ? 10 : undefined} maxLength={register ? 128 : undefined}
        autoComplete={register ? "new-password" : "current-password"} value={password}
        onChange={event => setPassword(event.target.value)} />
    </Field>
    {register && <>
      <Field label="Повторите пароль" inputId="password-confirm" error={errors.password_confirm}>
        <input type="password" required maxLength={128} autoComplete="new-password" value={confirmation}
          onChange={event => setConfirmation(event.target.value)} />
      </Field>
      <label className="access-consent"><input type="checkbox" required checked={consent}
        onChange={event => setConsent(event.target.checked)} />Я принимаю правила соревнования</label>
      {errors.accept_rules && <Alert kind="err">{errors.accept_rules}</Alert>}
    </>}
    <button className="btn access-submit" disabled={busy}>{busy ? "Подождите…" : register ? "Создать аккаунт" : "Войти"}
      <span aria-hidden="true">→</span>
    </button>
    {!register && <Link className="recover-link" to="/forgot">Забыли пароль?</Link>}
  </form>;
}
