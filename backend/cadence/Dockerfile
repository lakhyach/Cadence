# Cadence consolidated clinical API.
# Build context must be the repository root:
#   docker build -f backend/cadence/Dockerfile .
FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY backend/cadence/requirements.txt /app/backend/cadence/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/cadence/requirements.txt

COPY backend /app/backend
# Alembic config + migrations must be present so the deploy step
#   docker compose ... exec api alembic upgrade head
# runs inside this image (script_location is relative to /app).
COPY alembic.ini /app/alembic.ini

# Non-root runtime user; SQLite/dev DB and medical image storage live on a volume.
RUN useradd --create-home --uid 10001 cadence \
    && mkdir -p /data && chown -R cadence /data /app
USER cadence
VOLUME /data

EXPOSE 8000

# Default config reads env only; override everything via docker-compose.
# PYTHONPATH makes "backend.cadence.main:app" importable from /app.
ENV PYTHONPATH=/app
CMD ["python", "-m", "uvicorn", "backend.cadence.main:app", "--host", "0.0.0.0", "--port", "8000"]
