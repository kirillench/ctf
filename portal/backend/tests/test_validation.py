import pytest

from app.validation import (
    FieldError,
    check_grade,
    check_password,
    format_phone,
    normalize_email,
    normalize_institution,
    normalize_name_part,
    normalize_nickname,
    normalize_phone,
)


@pytest.mark.parametrize("raw", ["+7 (912) 345-67-89", "89123456789", "79123456789", "9123456789", " 8 912 345 67 89 "])
def test_phone_normalized(raw):
    assert normalize_phone(raw) == "+79123456789"


@pytest.mark.parametrize("raw,code", [
    ("", "required"),
    ("+7 (495) 123-45-67", "not_mobile"),
    ("12345", "format"),
    ("+1 912 345 67 89 0", "format"),
    ("8912abc4567", "format"),
])
def test_phone_rejected(raw, code):
    with pytest.raises(FieldError) as e:
        normalize_phone(raw)
    assert e.value.code == code


def test_format_phone():
    assert format_phone("+79123456789") == "+7 (912) 345-67-89"


@pytest.mark.parametrize("raw,expected", [
    ("иванов", "Иванов"),
    ("  петрова  ", "Петрова"),
    ("иванов-петров", "Иванов-Петров"),
    ("Анна Мария", "Анна Мария"),
    ("Семён", "Семён"),
])
def test_name_ok(raw, expected):
    assert normalize_name_part(raw, "last_name") == expected


@pytest.mark.parametrize("raw", ["Ivanov", "Иванов1", "И", "Иванов--Петров", "Иванов Петров Сидоров"])
def test_name_rejected(raw):
    with pytest.raises(FieldError):
        normalize_name_part(raw, "last_name")


def test_middle_name_optional():
    assert normalize_name_part("", "middle_name", required=False) is None


def test_email():
    assert normalize_email(" Ivan.Petrov@Example.COM ") == "ivan.petrov@example.com"
    with pytest.raises(FieldError):
        normalize_email("not-an-email")
    with pytest.raises(FieldError) as e:
        normalize_email("a@mailinator.com")
    assert e.value.code == "disposable"


def test_password():
    assert check_password("Correct-Horse-42")
    for bad in ("short", "1234567890", "aaaaaaaaaaaa"):
        with pytest.raises(FieldError):
            check_password(bad)
    with pytest.raises(FieldError):
        check_password("vasya12345@x.ru", "vasya12345@x.ru")


def test_nickname():
    assert normalize_nickname("h4ck3r_01") == "h4ck3r_01"
    for bad in ("ab", "хакер", "with space", "a" * 21):
        with pytest.raises(FieldError):
            normalize_nickname(bad)


def test_institution():
    assert normalize_institution("МБОУ «СОШ № 5»") == "МБОУ «СОШ № 5»"
    with pytest.raises(FieldError):
        normalize_institution("<script>")


def test_grade():
    assert check_grade("school", "9") == 9
    assert check_grade("college", 2) == 2
    with pytest.raises(FieldError):
        check_grade("school", 12)
    with pytest.raises(FieldError):
        check_grade("college", 5)
