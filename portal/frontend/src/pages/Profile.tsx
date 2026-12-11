import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, type Me } from "../api";
import { useSession } from "../session";
import { Alert, Field } from "../components/ui";
import DirectoryField from "../components/DirectoryField";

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
  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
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
        setError(Object.keys(err.fields).length ? "Исправьте ошибки в отмеченных полях" : err.message);
      } else setError("Ошибка сети");
    } finally {
      setBusy(false);
    }
  }

  const grades = form.edu_type === "college" ? COLLEGE_COURSES : SCHOOL_GRADES;

  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <h1>Профиль участника</h1>
      {locked && <Alert kind="warn">Соревнование началось — изменить данные может только организатор.</Alert>}
      <Alert kind="err">{error}</Alert>
      <Alert kind="ok">{saved}</Alert>
      <form onSubmit={submit} noValidate>
        <fieldset disabled={locked}>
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
          <Field label="Никнейм" required error={errors.nickname} hint="Виден в рейтинге вместо имени. Латиница, цифры, _ и -, 3–20 символов">
            <input type="text" value={form.nickname} onChange={set("nickname")} />
          </Field>
        </fieldset>

        <fieldset disabled={locked}>
          <legend>Учёба</legend>
          <Field label="Где вы учитесь" required error={errors.edu_type}>
            <select value={form.edu_type} onChange={(e) => {
              setInstitutionFromCatalog(false);
              setForm({ ...form, edu_type: e.target.value, grade: "", institution: "" });
            }}>
              <option value="">— выберите —</option>
              <option value="school">Школа</option>
              <option value="college">Колледж / техникум</option>
            </select>
          </Field>
          <div className="row">
            <DirectoryField field="region" label="Регион" value={form.region} error={errors.region}
              onSelect={region => { if (region !== form.region) {
                setInstitutionFromCatalog(false); setForm({ ...form, region, city: "", institution: "" });
              } }} />
            <DirectoryField field="city" label="Населённый пункт" value={form.city} region={form.region}
              disabled={!form.region} error={errors.city} onSelect={city => { if (city !== form.city) {
                setInstitutionFromCatalog(false); setForm({ ...form, city, institution: "" });
              } }} />
          </div>
          <DirectoryField field="institution" label="Учебное заведение" value={form.institution}
            city={form.city} region={form.region} kind={form.edu_type} error={errors.institution}
            disabled={!form.city || !form.edu_type} onSelect={(institution, manual) => {
              setInstitutionFromCatalog(!manual); setForm({ ...form, institution });
            }} />
          <Field label={form.edu_type === "college" ? "Курс" : "Класс"} required error={errors.grade}>
            <select value={form.grade} onChange={set("grade")} disabled={!form.edu_type}>
              <option value="">— выберите —</option>
              {grades.map((g) => (
                <option key={g} value={g}>{form.edu_type === "college" ? `${g} курс` : `${g} класс`}</option>
              ))}
            </select>
          </Field>
        </fieldset>

        <fieldset disabled={locked}>
          <legend>Контакты</legend>
          <Field label="Мобильный телефон" required error={errors.phone} hint="+7 9XX XXX-XX-XX. На этот номер позвонит организатор при восстановлении доступа">
            <input type="tel" value={form.phone} onChange={set("phone")} autoComplete="tel" placeholder="+7 (9__) ___-__-__" />
          </Field>
        </fieldset>

        {!consentGiven && !accountId && (
          <div className={"field" + (errors.accept_pd ? " invalid" : "")}>
            <label className="check">
              <input type="checkbox" checked={form.accept_pd} onChange={(e) => setForm({ ...form, accept_pd: e.target.checked })} />
              <span>Я даю согласие на обработку моих персональных данных <span className="req">*</span></span>
            </label>
            {errors.accept_pd && <div className="error">{errors.accept_pd}</div>}
          </div>
        )}

        {!locked && <button className="btn" disabled={busy}>Сохранить профиль</button>}
      </form>
    </div>
  );
}
