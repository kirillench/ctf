"""
Проверка и нормализация данных участника.

Каждая функция возвращает нормализованное значение или бросает FieldError
с машинным кодом и русским сообщением для показа под полем формы.
"""
import re
from dataclasses import dataclass

from email_validator import EmailNotValidError, validate_email

SCHOOL_GRADES = range(5, 12)  # 5–11 класс
COLLEGE_COURSES = range(1, 5)  # 1–4 курс

NAME_RE = re.compile(r"^[А-ЯЁ][а-яё]+(?:[- ][А-ЯЁ][а-яё]+)?$")
NICKNAME_RE = re.compile(r"^[A-Za-z0-9_-]{3,20}$")
PLACE_RE = re.compile(r"^[А-ЯЁа-яё0-9][А-ЯЁа-яё0-9 .,()«»\"'№-]*$")
INSTITUTION_RE = re.compile(r"^[А-ЯЁа-яёA-Za-z0-9][А-ЯЁа-яёA-Za-z0-9 .,()«»\"'№/+-]*$")

# Короткий список частых паролей; в бою стоит подключить большой словарь.
COMMON_PASSWORDS = {
    "1234567890", "0987654321", "qwertyuiop", "password12", "password123",
    "1q2w3e4r5t", "qwerty1234", "1111111111", "0000000000", "abcdefghij",
    "йцукенгшщз", "parol12345", "123456789a", "a123456789", "iloveyou12",
}

DISPOSABLE_EMAIL_DOMAINS = {
    "mailinator.com", "yopmail.com", "10minutemail.com", "tempmail.com",
    "guerrillamail.com", "temp-mail.org", "trashmail.com", "sharklasers.com",
}


@dataclass
class FieldError(Exception):
    field: str
    code: str
    message: str


def _collapse_spaces(value: str) -> str:
    return re.sub(r"\s+", " ", value or "").strip()


def normalize_name_part(value: str, field: str, required: bool = True) -> str | None:
    value = _collapse_spaces(value)
    if not value:
        if required:
            raise FieldError(field, "required", "Обязательное поле")
        return None
    if not 2 <= len(value) <= 50:
        raise FieldError(field, "length", "От 2 до 50 символов")
    # «иванов-петров» → «Иванов-Петров»
    value = re.sub(r"[А-ЯЁа-яё]+", lambda m: m.group(0).capitalize(), value)
    value = value.replace(" - ", "-")
    if not NAME_RE.match(value):
        raise FieldError(
            field, "format", "Только русские буквы; двойное имя — через дефис"
        )
    return value


def normalize_phone(value: str, field: str = "phone") -> str:
    """Российский мобильный номер → +79XXXXXXXXX."""
    raw = (value or "").strip()
    if not raw:
        raise FieldError(field, "required", "Обязательное поле")
    if re.search(r"[^\d\s()+\-]", raw):
        raise FieldError(field, "format", "Номер может содержать только цифры, пробелы, скобки, + и -")
    digits = re.sub(r"\D", "", raw)
    if len(digits) == 11 and digits[0] in "78":
        digits = digits[1:]
    elif len(digits) == 10:
        pass
    else:
        raise FieldError(field, "format", "Введите номер в формате +7 9XX XXX-XX-XX")
    if digits[0] != "9":
        raise FieldError(field, "not_mobile", "Нужен мобильный номер (начинается с +7 9…)")
    return "+7" + digits


def format_phone(phone: str | None) -> str | None:
    if not phone or len(phone) != 12:
        return phone
    d = phone[2:]
    return f"+7 ({d[:3]}) {d[3:6]}-{d[6:8]}-{d[8:]}"


def normalize_email(value: str, field: str = "email") -> str:
    value = (value or "").strip()
    if not value:
        raise FieldError(field, "required", "Обязательное поле")
    try:
        result = validate_email(value, check_deliverability=False)
    except EmailNotValidError:
        raise FieldError(field, "format", "Неверный адрес почты")
    email = result.normalized.lower()
    if len(email) > 254:
        raise FieldError(field, "length", "Слишком длинный адрес")
    if email.rsplit("@", 1)[1] in DISPOSABLE_EMAIL_DOMAINS:
        raise FieldError(field, "disposable", "Одноразовые почтовые ящики не принимаются")
    return email


def check_password(password: str, email: str | None = None, field: str = "password") -> str:
    password = password or ""
    if len(password) < 10:
        raise FieldError(field, "too_short", "Не короче 10 символов")
    if len(password) > 128:
        raise FieldError(field, "too_long", "Не длиннее 128 символов")
    if password.lower() in COMMON_PASSWORDS or len(set(password)) < 4:
        raise FieldError(field, "too_simple", "Слишком простой пароль")
    if email and password.lower() in (email.lower(), email.split("@")[0].lower()):
        raise FieldError(field, "same_as_email", "Пароль не должен совпадать с почтой")
    return password


def normalize_nickname(value: str, field: str = "nickname") -> str:
    value = (value or "").strip()
    if not value:
        raise FieldError(field, "required", "Обязательное поле")
    if not NICKNAME_RE.match(value):
        raise FieldError(
            field, "format", "3–20 символов: латинские буквы, цифры, _ и -"
        )
    return value


def normalize_place(value: str, field: str) -> str:
    value = _collapse_spaces(value)
    if not value:
        raise FieldError(field, "required", "Обязательное поле")
    if not 2 <= len(value) <= 100:
        raise FieldError(field, "length", "От 2 до 100 символов")
    if not PLACE_RE.match(value):
        raise FieldError(field, "format", "Используйте русские буквы")
    return value


def normalize_institution(value: str, field: str = "institution") -> str:
    value = _collapse_spaces(value)
    if not value:
        raise FieldError(field, "required", "Обязательное поле")
    if not 3 <= len(value) <= 200:
        raise FieldError(field, "length", "От 3 до 200 символов")
    if not INSTITUTION_RE.match(value):
        raise FieldError(field, "format", "Недопустимые символы в названии")
    return value


def check_grade(edu_type: str, grade, field: str = "grade") -> int:
    try:
        grade = int(grade)
    except (TypeError, ValueError):
        raise FieldError(field, "required", "Выберите класс или курс")
    allowed = SCHOOL_GRADES if edu_type == "school" else COLLEGE_COURSES
    if grade not in allowed:
        what = "класс" if edu_type == "school" else "курс"
        raise FieldError(field, "range", f"Недопустимый {what}")
    return grade
