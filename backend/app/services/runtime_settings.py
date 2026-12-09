"""AI settings an admin can change from the web (Part 6). Stored in app_settings; defaults come from config.py."""

import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import AppSetting

MIN_MINUTES, MAX_MINUTES = 10, 180


def defaults() -> dict:
    return {"llm_model": settings.llm_label_model, "max_video_minutes": settings.max_video_minutes}


def load(session: Session) -> dict:
    values = defaults()
    for row in session.scalars(select(AppSetting).where(AppSetting.key.in_(values))):
        values[row.key] = row.value
    return values


def save(session: Session, values: dict, user_id: uuid.UUID) -> None:
    for key, value in values.items():
        row = session.get(AppSetting, key)
        if row is None:
            session.add(AppSetting(key=key, value=value, updated_by=user_id))
        else:
            row.value = value
            row.updated_by = user_id
    session.commit()
