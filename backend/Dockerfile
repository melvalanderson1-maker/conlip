FROM python:3.12-slim-bookworm

ARG INSTALAR_NAVEGADOR=1
ARG INSTALAR_OFFICE=0
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates tzdata libatomic1 tesseract-ocr tesseract-ocr-spa \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

# Solo si tu scraper usa Playwright; con INSTALAR_NAVEGADOR=0 la imagen pesa mucho menos
RUN python --version && pip show playwright
RUN if [ "$INSTALAR_NAVEGADOR" = "1" ]; then python -m playwright install-deps chromium; fi
RUN if [ "$INSTALAR_NAVEGADOR" = "1" ]; then python -m playwright install chromium && chmod -R a+rX /ms-playwright; fi

# Solo el worker-ia lo pide (pesa unos 400 MB): convierte Word antiguo (.doc) a .docx
RUN if [ "$INSTALAR_OFFICE" = "1" ]; then apt-get update && apt-get install -y --no-install-recommends libreoffice-writer fonts-liberation && rm -rf /var/lib/apt/lists/*; fi

COPY . .

RUN useradd -m -u 1000 app \
    && mkdir -p /app/storage/aprende /app/storage/crm \
    && chown -R app:app /app
USER app

EXPOSE 8000

# UN solo worker: el tiempo real (WebSocket) y el límite de intentos viven en memoria
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*", "--ws-max-size", "4096"]