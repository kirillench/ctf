import type { ChangeEvent } from "react";

function digits(value: string) {
  return value.replace(/\D/g, "");
}

function formatPhone(number: string) {
  if (!number) return "";
  const parts = ["+7"];
  const national = number.slice(1);
  if (national) parts.push(" (" + national.slice(0, 3));
  if (national.length > 3) parts.push(") " + national.slice(3, 6));
  if (national.length > 6) parts.push("-" + national.slice(6, 8));
  if (national.length > 8) parts.push("-" + national.slice(8));
  return parts.join("");
}

export function editPhone(event: ChangeEvent<HTMLInputElement>, previous: string) {
  const input = event.currentTarget;
  const raw = input.value;
  const caret = input.selectionStart ?? raw.length;
  const action = (event.nativeEvent as InputEvent).inputType;
  let number = digits(raw);
  let before = digits(raw.slice(0, caret)).length;

  // Deleting just a separator should remove the adjacent digit.
  if (number === digits(previous) && number && raw.length < previous.length) {
    if (action === "deleteContentBackward") before = Math.max(0, before - 1);
    if (action === "deleteContentBackward" || action === "deleteContentForward") {
      number = number.slice(0, before) + number.slice(before + 1);
    }
  }
  if (number.startsWith("9")) {
    number = "7" + number;
    before++;
  }
  if (number && !/^[78]/.test(number)) return raw;
  if (number.length > 11) return previous;

  const formatted = formatPhone(number);
  let position = 0;
  while (position < formatted.length && before > 0) {
    if (/\d/.test(formatted[position])) before--;
    position++;
  }
  input.value = formatted;
  input.setSelectionRange(position, position);
  return formatted;
}
