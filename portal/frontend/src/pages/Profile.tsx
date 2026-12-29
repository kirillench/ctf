import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, type Me } from "../api";
import { useSession } from "../session";
import { Alert, Field } from "../components/ui";
import { editPhone } from "../components/editPhone";
import DirectoryField from "../components/DirectoryField";

import "./enrollment.css";

const steps = ["Участник", "Учёба", "Контакты"];
const fields = [
  ["last_name", "first_name", "middle_name", "nickname"],
  ["edu_type", "region", "city", "institution", "grade"],
  ["phone", "accept_pd"],
];

const SCHOOL_GRADES = [5, 6, 7, 8, 9, 10, 11];
const COLLEGE_COURSES = [1, 2, 3, 4];

type Form = {
  last_name: string; first_name: string; middle_name: string; nickname: string; phone: string;
  edu_type: string; region: string; city: string; institution: string; grade: string; accept_pd: boolean;
};

export default function ProfilePage({ accountId, onSaved }: { accountId?: number; onSaved?: () => void } = {}) {
  const { me: sessionMe, refresh: refreshSession } = useSession();
  const [participant, setParticipant] = useState<Me | null>(null);
  const me = accountId ? participant : sessionMe;
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const panel = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [institutionFromCatalog, setInstitutionFromCatalog] = useState(false);

  useEffect(() => {
    if (!accountId) return;
    api<Me>(`/api/admin/accounts/${accountId}/profile`).then(setParticipant)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Ошибка сети"));
  }, [accountId]);

  useEffect(() => {
    if (!me || form) return;
    const p = me.profile;
    setForm({
      last_name: p?.last_name ?? "", first_name: p?.first_name ?? "", middle_name: p?.middle_name ?? "",
      nickname: p?.nickname ?? "", phone: p?.phone_display ?? "", edu_type: p?.edu_type ?? "",
      region: p?.region ?? "", city: p?.city ?? "", institution: p?.institution ?? "",
      grade: p?.grade ? String(p.grade) : "", accept_pd: false,
    });
  }, [me, form]);

  if (!me || !form) return error ? <Alert kind="err">{error}</Alert> : null;
  const locked = !accountId && me.competition.profile_locked && me.profile_status !== "incomplete";
  const consentGiven = me.profile?.pd_consent;
  const wizard = !accountId && !locked && (!me.profile_status || me.profile_status === "incomplete");
  function goTo(index: number, invalid = false) {
    setStep(index);
    requestAnimationFrame(() => {
      const field = invalid && panel.current?.querySelector<HTMLElement>(
        "fieldset:not([hidden]) [aria-invalid=true]:enabled, .invalid input[type=checkbox]"
      );
      const target = field || panel.current?.querySelector<HTMLElement>("h1");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    });
  }

  function checkStep(data: Form) {
    const issues: Record<string, string> = {};
    for (const key of fields[step]) {
      const value = data[key as keyof Form];
      if (key !== "middle_name" && typeof value === "string" && !value.trim()) issues[key] = "Обязательное поле";
    }
    if (step === 0) {
      for (const key of ["last_name", "first_name", "middle_name"] as const) {
        const part = data[key].trim().replace(/\s+/g, " ").replace(/ - /g, "-");
        if (part && (part.length > 50 || !/^[а-яё]{2,}([ -][а-яё]{2,})?$/i.test(part))) {
          issues[key] = "Используйте русские буквы, от 2 до 50 символов";
        }
      }
      if (!/^[a-z0-9_-]{3,20}$/i.test(data.nickname.trim())) issues.nickname = "От 3 до 20 символов: латиница, цифры, _ или -";
    }
    if (step === 2) {
      if (!/^79[0-9]{9}$/.test(data.phone.replace(/\D/g, ""))) issues.phone = "Проверьте мобильный номер";
      if (!consentGiven && !data.accept_pd) issues.accept_pd = "Необходимо согласие на обработку данных";
    }
    return issues;
  }

  const set = (k: keyof Form) => (e: { target: { value: string } }) => {
    setForm({ ...form, [k]: e.target.value });
    clear(k);
  };
  function clear(key: keyof Form) {
    if (errors[key]) setErrors(prev => ({ ...prev, [key]: "" }));
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || locked) return;
    if (wizard) {
      const issues = checkStep(form!);
      setError("");
      setErrors(issues);
      if (Object.keys(issues).length) return goTo(step, true);
      if (step < steps.length - 1) return goTo(step + 1);
    }
    setBusy(true);
    setErrors({});
    setError("");
    setSaved("");
    const wasIncomplete = me!.profile_status === "incomplete";
    try {
      const path = accountId ? `/api/admin/accounts/${accountId}/profile` : "/api/me/profile";
      const updated = await api<Me>(path, { method: "PUT", body: { ...form, grade: form!.grade || null,
        institution_from_catalog: institutionFromCatalog } });
      const fresh = accountId ? updated : await refreshSession();
      if (accountId) {
        setParticipant(updated);
        setSaved("Профиль сохранён");
        onSaved?.();
      }
      else if (wasIncomplete && fresh?.profile_status === "ready") navigate("/cabinet");
      else setSaved("Профиль сохранён");
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields);
        const first = fields.findIndex(keys => keys.some(key => err.fields[key]));
        if (first >= 0) goTo(wizard ? first : 0, true);
        setError(Object.keys(err.fields).length ? "Исправьте ошибки в отмеченных полях" : err.message);
      } else setError("Ошибка сети");
    } finally {
      setBusy(false);
    }
  }

  const grades = form.edu_type === "college" ? COLLEGE_COURSES : SCHOOL_GRADES;

  return (
    <div ref={panel} className={accountId ? "card" : "card enrollment"} style={{ maxWidth: 760 }}>
      <h1 tabIndex={-1} aria-label={wizard ? "Профиль участника. Шаг " + (step + 1) + " из 3. " + steps[step] : undefined}>Профиль участника</h1>
      {wizard && <ol className="step-track" aria-label="Заполнение профиля">
        {steps.map((label, index) => <li key={label} aria-current={index === step ? "step" : undefined}
          className={index < step ? "complete" : ""}>{index < step ? "✓" : index + 1} {label}</li>)}
      </ol>}
      {locked && <Alert kind="warn">Соревнование началось — изменить данные может только организатор.</Alert>}
      <Alert kind="err">{error}</Alert>
      <Alert kind="ok">{saved}</Alert>
      <form onSubmit={submit} noValidate onChange={event => {
        if (event.target instanceof HTMLInputElement && event.target.type === "search") return;
        setSaved("");
        setError("");
      }}>
        <fieldset hidden={wizard && step !== 0} disabled={locked}>
          <legend>Участник</legend>
          <div className="row">
            <Field label="Фамилия" required error={errors.last_name}>
              <input type="text" value={form.last_name} onChange={set("last_name")} autoComplete="family-name" />
            </Field>
            <Field label="Имя" required error={errors.first_name}>
              <input type="text" value={form.first_name} onChange={set("first_name")} autoComplete="given-name" />
            </Field>
            <Field label="Отчество" error={errors.middle_name} hint="Если есть">
              <input type="text" value={form.middle_name} onChange={set("middle_name")} autoComplete="additional-name" />
            </Field>
          </div>
          <Field label="Никнейм" required error={errors.nickname} hint="Для рейтинга. От 3 до 20 символов — латинские буквы, цифры, дефис или подчёркивание.">
            <input type="text" value={form.nickname} onChange={set("nickname")} />
          </Field>
        </fieldset>

        <fieldset hidden={wizard && step !== 1} disabled={locked}>
          <legend>Учёба</legend>
          <Field label="Где вы учитесь" required error={errors.edu_type}>
            <select value={form.edu_type} onChange={(e) => {
              setInstitutionFromCatalog(false);
              clear("edu_type"); setForm({ ...form, edu_type: e.target.value, grade: "", institution: "" });
            }}>
              <option value="" hidden disabled>—</option>
              <option value="school">Школа</option>
              <option value="college">Колледж / техникум</option>
            </select>
          </Field>
          <div className="row">
            <DirectoryField field="region" label="Регион" value={form.region} error={errors.region}
              onSelect={region => { if (region !== form.region) {
                setInstitutionFromCatalog(false); clear("region"); setForm({ ...form, region, city: "", institution: "" });
              } }} />
            <DirectoryField field="city" label="Населённый пункт" value={form.city} region={form.region}
              disabled={!form.region} error={errors.city} onSelect={city => { if (city !== form.city) {
                setInstitutionFromCatalog(false); clear("city"); setForm({ ...form, city, institution: "" });
              } }} />
          </div>
          <DirectoryField field="institution" label="Учебное заведение" value={form.institution}
            city={form.city} region={form.region} kind={form.edu_type} error={errors.institution}
            disabled={!form.city || !form.edu_type} onSelect={(institution, manual) => {
              setInstitutionFromCatalog(!manual); clear("institution"); setForm({ ...form, institution });
            }} />
          <Field label={form.edu_type === "college" ? "Курс" : "Класс"} required error={errors.grade}>
            <select value={form.grade} onChange={set("grade")} disabled={!form.edu_type}>
              <option value="" hidden disabled>—</option>
              {grades.map((g) => (
                <option key={g} value={g}>{form.edu_type === "college" ? `${g} курс` : `${g} класс`}</option>
              ))}
            </select>
          </Field>
        </fieldset>

        <fieldset hidden={wizard && step !== 2} disabled={locked}>
          <legend>Контакты</legend>
          <Field label="Мобильный телефон" required error={errors.phone}>
            <input type="tel" inputMode="tel" autoComplete="tel" value={form.phone}
              onChange={event => { clear("phone"); setForm({ ...form, phone: editPhone(event, form.phone) }); }} />
          </Field>
        </fieldset>

        {(!wizard || step === 2) && !consentGiven && !accountId && (
          <div className={"field" + (errors.accept_pd ? " invalid" : "")}>
            <label className="check">
              <input type="checkbox" checked={form.accept_pd} onChange={(e) => { clear("accept_pd"); setForm({ ...form, accept_pd: e.target.checked }); }} />
              <span>Я даю согласие на обработку моих персональных данных <span className="req">*</span></span>
            </label>
            {errors.accept_pd && <div className="error">{errors.accept_pd}</div>}
          </div>
        )}

        {!locked && <div className="enroll-actions">
          {wizard && step > 0 && <button type="button" className="btn secondary" disabled={busy}
            onClick={() => { setError(""); setErrors({}); goTo(step - 1); }}>Назад</button>}
          <button type="submit" className="btn" disabled={busy}>
            {busy ? "Сохраняем…" : wizard && step < 2 ? "Далее" : "Сохранить профиль"}
          </button>
        </div>}
      </form>
    </div>
  );
}
