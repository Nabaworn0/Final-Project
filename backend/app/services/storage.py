"""Keep uploaded files on the server's disk, outside any public folder."""

import hashlib
import uuid
from pathlib import Path

from ..config import settings


def save_upload(owner_id: uuid.UUID, file_format: str, data: bytes) -> tuple[str, str]:
    """Store the bytes under a random name and return (relative path, sha256)."""
    digest = hashlib.sha256(data).hexdigest()
    relative = Path("lesson-plans") / str(owner_id) / f"{uuid.uuid4()}.{file_format}"
    target = settings.upload_dir / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return relative.as_posix(), digest


def delete_upload(relative: str) -> None:
    (settings.upload_dir / relative).unlink(missing_ok=True)
