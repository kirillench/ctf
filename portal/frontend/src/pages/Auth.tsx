import { useState, type FormEvent } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { api, ApiError } from "../api";
import { Alert, Field, Spinner } from "../components/ui";
import { useSession } from "../session";

import SecretInput from "../components/SecretInput";
import "./enrollment.css";

export function AuthLayout() {
  const { pathname } = useLocation();
  const { me, loading } = useSession();
  if (loading) return <Spinner />;
  if (me) {
    const destination = me.role === "participant" ? "/cabinet" : "/admin";
    return <Navigate to={me.must_change_password ? "/password" : destination} replace />;
  }
  return <section className="auth-layout">
    <div className="auth-paper">
      <img className="mission-mark" src="/cyberquest/VKALOGO.png" alt="Эмблема Академии" />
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
  const { refresh } = useSession();
  const navigate = useNavigate();
  const [identity, setIdentity] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);


  const mismatch = confirmation.length > 0 && password !== confirmation;
  const lengthOK = Array.from(password).length >= 10;
  const varietyOK = new Set(password).size >= 4;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (register && (!lengthOK || !varietyOK)) {
      setErrors({ password: "Нужно минимум 10 символов, из них хотя бы 4 разных" });
      document.getElementById("password")?.focus();
      return;
    }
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
        required maxLength={register ? 254 : undefined} value={identity} onChange={event => { setIdentity(event.target.value); setErrors({}); setError(""); }} />
    </Field>
    <Field label="Пароль" inputId="password" error={errors.password}>
      <SecretInput caption="пароль" required maxLength={register ? 128 : undefined}
        autoComplete={register ? "new-password" : "current-password"} value={password}
        onChange={event => { setPassword(event.target.value); setErrors(old => ({ ...old, password: "", password_confirm: "" })); setError(""); }} />
    </Field>
    {register && <>
      <div className="password-guide" aria-live="polite">
        <span data-ok={lengthOK}>{lengthOK ? "✓ " : ""}От 10 символов</span>
        <span data-ok={varietyOK}>{varietyOK ? "✓ " : ""}Минимум 4 разных</span>
      </div>
      <Field label="Повторите пароль" inputId="password-confirm"
        error={mismatch ? "Пароли не совпадают" : errors.password_confirm}
        hint={confirmation && !mismatch ? "Пароли совпадают" : undefined}>
        <SecretInput caption="повтор пароля" required maxLength={128} autoComplete="new-password" value={confirmation}
          onChange={event => { setConfirmation(event.target.value); setErrors(old => ({ ...old, password_confirm: "" })); }} />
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
