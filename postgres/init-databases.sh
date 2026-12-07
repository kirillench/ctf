#!/bin/bash
# Создаёт две изолированные базы: portal (персональные данные) и ctfd (игра).
# Выполняется один раз, при первом запуске контейнера с пустым томом.
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -v portal_pw="$PORTAL_DB_PASSWORD" -v ctfd_pw="$CTFD_DB_PASSWORD" <<'SQL'
CREATE USER portal WITH PASSWORD :'portal_pw';
CREATE DATABASE portal OWNER portal;
REVOKE ALL ON DATABASE portal FROM PUBLIC;

CREATE USER ctfd WITH PASSWORD :'ctfd_pw';
CREATE DATABASE ctfd OWNER ctfd;
REVOKE ALL ON DATABASE ctfd FROM PUBLIC;
SQL
