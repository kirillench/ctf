import { cloneElement, isValidElement, useId, type InputHTMLAttributes, type ReactNode } from "react";

export function Field({
  label,
  inputId,
  error,
  hint,
  required,
  children,
}: {
  label: string;
  inputId?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
}) {
  const generated = useId();
  const id = inputId || generated;
  const descriptionId = hint || error ? id + "-description" : undefined;
  return (
    <div className={"field" + (error ? " invalid" : "")}>
      <label htmlFor={id}>
        {label} {required && <span className="req">*</span>}
      </label>
      {isValidElement<InputHTMLAttributes<HTMLInputElement>>(children)
        ? cloneElement(children, { id, "aria-invalid": !!error, "aria-required": required, "aria-describedby": descriptionId })
        : children}
      {hint && !error && <div className="hint" id={descriptionId}>{hint}</div>}
      {error && <div className="error" id={descriptionId}>{error}</div>}
    </div>
  );
}

export function TextInput(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input type="text" {...props} />;
}

export function Alert({ kind, children }: { kind: "err" | "ok" | "warn"; children: ReactNode }) {
  if (!children) return null;
  return <div className={`alert ${kind}`}>{children}</div>;
}

export function Spinner() {
  return <p className="muted">Загрузка…</p>;
}

export function formatDate(iso: string | null) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("ru-RU", { dateStyle: "long", timeStyle: "short" });
}
