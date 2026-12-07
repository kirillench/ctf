"""
Сквозная проверка запущенного стенда: регистрация → профиль → задания → флаг → рейтинг,
а также сброс пароля организатором.

Запуск (стенд поднят через docker compose):
    python3 scripts/smoke_test.py http://localhost:8080 <email организатора> <пароль организатора>

Нужно хотя бы одно видимое задание в CTFd с флагом, переданным в --flag (по умолчанию не проверяется).
"""
import argparse
import random
import sys

import httpx

H = {"X-Requested-With": "portal"}


def check(cond, msg):
    print(("OK   " if cond else "FAIL ") + msg)
    if not cond:
        sys.exit(1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("base")
    ap.add_argument("org_email")
    ap.add_argument("org_password")
    ap.add_argument("--flag", help="правильный флаг первого задания")
    a = ap.parse_args()

    n = random.randint(10000, 99999)
    email = f"student{n}@example.org"
    pw = f"Strong-pass-{n}"
    c = httpx.Client(base_url=a.base, headers=H, timeout=20)

    r = c.post("/api/auth/register", json={"email": email, "password": pw, "password_confirm": pw, "accept_rules": True})
    check(r.status_code == 201, f"регистрация {r.status_code}")

    r = c.post("/api/auth/register", json={"email": "bad", "password": "1", "password_confirm": "2"})
    fields = {e["field"] for e in r.json()["detail"]["errors"]}
    check(r.status_code == 422 and {"email", "password", "password_confirm", "accept_rules"} <= fields, "ошибки регистрации по полям")

    r = c.get("/api/tasks")
    check(r.status_code == 403 and r.json()["detail"]["code"] == "profile_incomplete", "задания закрыты до заполнения профиля")

    r = c.post("/api/tasks/1/attempt", json={"flag": "x"}, headers={"X-Requested-With": ""})
    check(r.status_code == 403 and r.json()["detail"]["code"] == "csrf", "запрос без CSRF-заголовка отклонён")

    bad = {"last_name": "Ivanov", "first_name": "", "nickname": "я", "phone": "+7 495 123 45 67",
           "edu_type": "school", "region": "", "city": "Рязань", "institution": "Школа 1", "grade": 12}
    r = c.put("/api/me/profile", json=bad)
    fields = {e["field"] for e in r.json()["detail"]["errors"]}
    check(r.status_code == 422 and {"last_name", "first_name", "nickname", "phone", "region", "grade", "accept_pd"} <= fields,
          f"ошибки профиля по полям: {sorted(fields)}")

    phone = f"+7 (9{n % 100:02d}) {n % 1000:03d}-{n % 100:02d}-{(n // 100) % 100:02d}"
    good = {"last_name": "иванов", "first_name": "Пётр", "middle_name": "Сергеевич", "nickname": f"player{n}",
            "phone": phone, "edu_type": "school", "region": "Рязанская область", "city": "г. Рязань",
            "institution": "МБОУ «Школа № 5»", "grade": 10, "accept_pd": True}
    r = c.put("/api/me/profile", json=good)
    check(r.status_code == 200, f"профиль сохранён {r.status_code} {r.text[:200]}")
    me = r.json()
    check(me["profile"]["last_name"] == "Иванов" and me["profile"]["phone"].startswith("+79"), "данные нормализованы")
    check(me["profile_status"] == "ready", f"статус профиля: {me['profile_status']}")
    check(me["ctfd_ready"], "игровой аккаунт в CTFd создан")

    r = c.get("/api/tasks")
    check(r.status_code == 200, f"список заданий {r.status_code} {r.text[:200]}")
    tasks = r.json()["tasks"]
    print(f"     заданий: {len(tasks)}")
    if tasks:
        t = tasks[0]
        r = c.get(f"/api/tasks/{t['id']}")
        check(r.status_code == 200 and "description_html" in r.json(), "карточка задания")
        r = c.post(f"/api/tasks/{t['id']}/attempt", json={"flag": "definitely-wrong"})
        check(r.status_code == 200 and r.json()["status"] == "incorrect", f"неверный флаг: {r.json()}")
        if a.flag:
            r = c.post(f"/api/tasks/{t['id']}/attempt", json={"flag": a.flag})
            check(r.json()["status"] == "correct", f"верный флаг: {r.json()}")
            r = c.get("/api/scoreboard")
            me_row = [x for x in r.json()["rows"] if x["me"]]
            check(me_row and me_row[0]["score"] == t["value"], f"баллы в рейтинге: {me_row}")

    # Восстановление доступа через организатора
    r = c.post("/api/auth/password/request", json={"contact": email, "last_name": "Иванов", "first_name": "Пётр"})
    check(r.status_code == 200, "заявка на сброс пароля")
    org = httpx.Client(base_url=a.base, headers=H, timeout=20)
    r = org.post("/api/auth/login", json={"login": a.org_email, "password": a.org_password})
    check(r.status_code == 200, "вход организатора")
    reqs = org.get("/api/admin/password-requests").json()["rows"]
    req = next(x for x in reqs if x["contact"] == email)
    check(req["matched"] and req["matched"]["phone"], "заявка сопоставлена с участником и его телефоном")
    temp = org.post(f"/api/admin/accounts/{req['matched']['account_id']}/reset-password",
                    json={"request_id": req["id"]}).json()["temp_password"]

    r = c.get("/api/me")
    check(r.status_code == 401, "старая сессия участника завершена после сброса")
    r = c.post("/api/auth/login", json={"login": phone, "password": temp})
    check(r.status_code == 200 and r.json()["must_change_password"], "вход по телефону с временным паролем")
    r = c.get("/api/tasks")
    check(r.status_code == 403 and r.json()["detail"]["code"] == "must_change_password", "до смены пароля задания закрыты")
    new_pw = f"Another-pass-{n}"
    r = c.post("/api/me/password", json={"current_password": temp, "new_password": new_pw, "new_password_confirm": new_pw})
    check(r.status_code == 200, "смена пароля")
    r = c.get("/api/tasks")
    check(r.status_code == 200, "после смены пароля задания снова доступны")
    print("Все проверки пройдены")


if __name__ == "__main__":
    main()
