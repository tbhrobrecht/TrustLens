# Backend API image for Cloud Run. Build context is the repository root because
# the API reads benchmarks/ relative to the repository root.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app
COPY backend/requirements.lock backend/requirements.lock
RUN pip install -r backend/requirements.lock

COPY backend backend
COPY benchmarks benchmarks
COPY demo_repository demo_repository

WORKDIR /app/backend
# Cloud Run injects PORT; the trustlens package is imported from source so ROOT resolves to /app.
CMD ["sh", "-c", "exec uvicorn trustlens.api:app --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers --forwarded-allow-ips='*'"]
