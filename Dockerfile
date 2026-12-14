FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/opt/hf \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends curl \
    && rm -rf /var/lib/apt/lists/*

# CPU torch first so requirements cannot pull a CUDA wheel.
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app ./app
COPY scripts ./scripts
COPY sql ./sql
COPY demo ./demo
COPY slopium-scorer ./slopium-scorer
COPY deploy/init_db.sh ./deploy/init_db.sh

# Bake Hub weights into the image when local safetensors are absent so runtime
# does not need outbound Hugging Face access.
RUN python - <<'PY'
import json
from pathlib import Path

model_dir = Path("slopium-scorer/slopium-scorer")
weights = model_dir / "model.safetensors"
if weights.exists():
    print(f"using local weights: {weights} ({weights.stat().st_size} bytes)")
else:
    cal_path = model_dir / "slopium_calibration.json"
    hub = "thenlper/gte-base"
    if cal_path.exists():
        data = json.loads(cal_path.read_text(encoding="utf-8"))
        hub = str(data.get("base_model") or hub)
    print(f"downloading hub model into HF_HOME: {hub}")
    from sentence_transformers import SentenceTransformer
    SentenceTransformer(hub)
print("scorer assets ready")
PY

RUN useradd --create-home --uid 10001 appuser \
    && chown -R appuser:appuser /app /opt/hf \
    && chmod +x /app/deploy/init_db.sh

USER appuser

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips=*"]
