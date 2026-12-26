from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from .config import settings
from .db import engine
from .routers import admin, attendance, auth, courses, dashboard, demo, evaluations, exams, lesson_plans, sso, teaching_sessions, users

app = FastAPI(
    title="CED Teaching Assessment API",
    version="0.1.0",
    description="ระบบสนับสนุนการวัดประเมินผลในรายวิชาฝึกปฏิบัติการสอน",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
for module in (auth, sso, demo, users, courses, attendance, lesson_plans, teaching_sessions, evaluations, exams, dashboard, admin):
    app.include_router(module.router, prefix="/api/v1")


@app.get("/api/v1/health", tags=["system"])
def health() -> dict:
    with engine.connect() as connection:
        connection.execute(text("SELECT 1"))
    return {"status": "ok", "database": "ok"}
