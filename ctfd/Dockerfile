FROM ctfd/ctfd:3.8.0

USER root
# В образе CTFd нет драйвера PostgreSQL
RUN PIP_DEFAULT_TIMEOUT=120 /opt/venv/bin/pip install --no-cache-dir psycopg2-binary==2.9.10
COPY --chown=1001:1001 plugins/portal_bridge /opt/CTFd/CTFd/plugins/portal_bridge
USER 1001
