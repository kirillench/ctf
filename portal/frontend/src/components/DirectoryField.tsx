import { useEffect, useRef, useState } from "react";
import { api } from "../api";

type Props = {
  field: "region" | "city" | "institution"; label: string; value: string;
  region?: string; city?: string; kind?: string; error?: string; disabled?: boolean;
  onSelect: (value: string, manual: boolean) => void;
};

export default function DirectoryField({ field, label, value, region = "", city = "", kind = "",
  error, disabled, onSelect }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!open) return;
    let active = true;
    setStatus("Поиск…");
    setRows([]);
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ region, city, kind, q: query });
      api<string[]>(`/api/directory/${field}?${params}`).then(result => {
        if (active) { setRows(result); setStatus(result.length ? "" : "Совпадений нет"); }
      }).catch(() => { if (active) setStatus("Справочник временно недоступен"); });
    }, 120);
    return () => { active = false; clearTimeout(timer); };
  }, [open, field, region, city, kind, query]);

  function choose(name: string, manual: boolean) {
    onSelect(name, manual);
    dialog.current?.close();
  }
  function show(trigger: HTMLButtonElement) {
    const sheet = dialog.current;
    if (!sheet) return;
    setQuery("");
    setRows([]);
    setOpen(true);
    sheet.showModal();
    if (window.matchMedia("(min-width: 651px)").matches) {
      const rect = trigger.getBoundingClientRect();
      sheet.style.setProperty("--picker-left", `${Math.max(12, Math.min(rect.left, innerWidth - sheet.offsetWidth - 12))}px`);
      sheet.style.setProperty("--picker-top", `${Math.max(12, Math.min(rect.bottom + 5, innerHeight * .28))}px`);
    }
    search.current?.focus();
  }
  return <div className="field directory-field">
    <label htmlFor={field}>{label} <span className="req">*</span></label>
    <button id={field} type="button" className="directory-trigger" disabled={disabled}
      aria-haspopup="dialog" aria-invalid={Boolean(error)}
      onClick={event => show(event.currentTarget)}>
      {value || "Выберите из списка"} <span aria-hidden="true">⌄</span>
    </button>
    {error && <div className="error">{error}</div>}
    <dialog ref={dialog} className="directory-dialog" aria-label={label} onClose={() => setOpen(false)}>
      <header><h2>{label}</h2><button type="button" aria-label="Закрыть" onClick={() => dialog.current?.close()}>×</button></header>
      <input ref={search} type="search" aria-label={`Поиск: ${label}`} maxLength={field === "institution" ? 200 : 100}
        placeholder="Введите название или его часть" value={query} onChange={event => setQuery(event.target.value)}
        onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />
      <div className="directory-results">
        {status && <p role="status">{status}</p>}
        {rows.map(name => <button type="button" key={name} onClick={() => choose(name, false)}>{name}</button>)}
      </div>
      {query.trim() && !rows.includes(query.trim()) &&
        <button className="manual-choice" type="button" onClick={() => choose(query.trim(), true)}>Ввести вручную · {query.trim()}</button>}
      <small>Города — <a href="https://github.com/hflabs/city">HFLabs</a>. Организации — © <a href="https://www.openstreetmap.org/copyright">участники OpenStreetMap, ODbL</a>.</small>
    </dialog>
  </div>;
}
