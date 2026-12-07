FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

# uv ставит зависимости быстрее pip и устойчивее к медленной сети
COPY --from=ghcr.io/astral-sh/uv:0.5.14 /uv /bin/uv
ENV UV_HTTP_TIMEOUT=120
COPY requirements.txt .
RUN uv pip install --system --no-cache -r requirements.txt

COPY . .
RUN useradd --no-log-init -u 1001 portal && chown -R portal /app
USER portal

EXPOSE 8000
# Миграции базы, затем API
CMD ["sh", "-c", "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 8000 --proxy-headers --forwarded-allow-ips='*'"]
