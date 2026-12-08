FROM python:3.12-slim
WORKDIR /work
COPY run_test.py sample_plan.json gold_labels.json ./
ENTRYPOINT ["python", "run_test.py"]
