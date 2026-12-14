FROM docker.io/library/python:3.13-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ backend/
COPY ml/*.json ml/
USER 65534
CMD ["python","-m","uvicorn","backend.main:app","--host","0.0.0.0","--port","8000"]
