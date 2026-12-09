"""Celery worker. Start with:  celery -A app.worker worker --concurrency=1 --loglevel=info

One job at a time: the ASR model already uses several CPU threads.
"""

from celery import Celery

from .config import settings

celery_app = Celery("ced", broker=settings.redis_url, backend=settings.redis_url)
celery_app.conf.update(
    task_acks_late=True,  # a job is not lost if the worker stops mid-way
    worker_prefetch_multiplier=1,
    task_track_started=True,
    broker_connection_retry_on_startup=True,
)


@celery_app.task(name="analysis.run")
def run_analysis(job_id: str) -> None:
    from .services.pipeline import run_job

    run_job(job_id)


def enqueue(job_id) -> None:
    run_analysis.delay(str(job_id))
