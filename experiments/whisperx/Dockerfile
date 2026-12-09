FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
# CPU-only torch first, so pip does not pull the multi-GB CUDA build
RUN pip install --no-cache-dir torch torchaudio --index-url https://download.pytorch.org/whl/cpu
RUN pip install --no-cache-dir whisperx yt-dlp
WORKDIR /work
COPY run_test.py .
ENV HF_HOME=/work/cache
ENTRYPOINT ["python", "run_test.py"]
