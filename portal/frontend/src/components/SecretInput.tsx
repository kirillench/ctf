import { useState, type InputHTMLAttributes } from "react";

export default function SecretInput({ caption, ...props }: InputHTMLAttributes<HTMLInputElement> & { caption: string }) {
  const [visible, setVisible] = useState(false);
  return <div className="secret-control">
    <input {...props} type={visible ? "text" : "password"} />
    <button type="button" aria-label={(visible ? "Скрыть " : "Показать ") + caption}
      onClick={() => setVisible(!visible)}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
        <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
        <circle cx="12" cy="12" r="3" />
        {visible && <path d="M3 3L21 21" />}
      </svg>
    </button>
  </div>;
}
