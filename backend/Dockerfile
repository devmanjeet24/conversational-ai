# The API server.
#   docker build -t cai-backend backend                    the server
#   docker build --target test -t cai-backend-test backend  the same image plus the tests; running it runs the unit tests
#
# The image never changes a database by itself. Migrations are their own command:
#   docker run --rm -e DATABASE_URL=... cai-backend alembic -c backend/alembic.ini upgrade head

FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1 \
    TIKTOKEN_CACHE_DIR=/opt/tiktoken
WORKDIR /srv
# Packages first: this layer is reused until the lock file changes
COPY requirements.lock backend/requirements.lock
RUN pip install --no-deps -r backend/requirements.lock && pip check
# The token counter downloads its word list on first use; do it now, so a start never depends on that download
RUN python -c "import tiktoken; tiktoken.get_encoding('cl100k_base')" && chmod -R a+rX /opt/tiktoken
RUN useradd --system --uid 10001 --no-create-home app
COPY __init__.py alembic.ini backend/
COPY migrations backend/migrations
COPY scripts backend/scripts
COPY app backend/app

FROM base AS test
COPY requirements.txt requirements-dev.txt pytest.ini backend/
RUN pip install -c backend/requirements.lock -r backend/requirements-dev.txt
COPY tests backend/tests
USER app
WORKDIR /srv/backend
# test_portfolio_card reads a file of the repository that is not part of the server
CMD ["python", "-m", "pytest", "-q", "-W", "ignore", "-p", "no:cacheprovider", "-m", "unit", "--ignore=tests/test_portfolio_card.py"]

# Last, so a plain "docker build" makes this one
FROM base AS server
USER app
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:' + os.getenv('PORT', '8000') + '/health', timeout=4)"]
# PORT is set by the host (Render). "exec" makes the server process number 1, so it gets the stop signal and can finish cleanly.
# FORWARDED_ALLOW_IPS (read by uvicorn) decides whether the visitor's address is taken from the proxy's header: see DEPLOY.md.
CMD ["sh", "-c", "exec uvicorn backend.app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
