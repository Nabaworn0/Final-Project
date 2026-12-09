FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
# ONNX Runtime only: no PyTorch needed for this model
RUN pip install --no-cache-dir onnxruntime sentencepiece soundfile numpy huggingface_hub
WORKDIR /work
COPY run_test.py .
ENV HF_HOME=/work/cache
ENTRYPOINT ["python", "run_test.py"]
