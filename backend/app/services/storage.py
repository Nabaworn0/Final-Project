"""Keep uploaded files on the server's disk, outside any public folder."""

import hashlib
import os
import uuid
from pathlib import Path

from ..config import settings


def sync_to_disk(path: Path) -> None:
    """Make a just-written file survive a crash. Without it the bytes can sit in the OS page cache:
    when Docker stopped mid-job a recording was left as a 0-byte file while its database row (which
    PostgreSQL syncs) said 4 MB."""
    with path.open("rb") as handle:
        os.fsync(handle.fileno())
    try:  # the directory entry of a new file, too (Linux; not possible on Windows)
        fd = os.open(path.parent, os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(fd)
    except OSError:
        pass
    finally:
        os.close(fd)


def save_upload(owner_id: uuid.UUID, file_format: str, data: bytes) -> tuple[str, str]:
    """Store the bytes under a random name and return (relative path, sha256)."""
    digest = hashlib.sha256(data).hexdigest()
    relative = Path("lesson-plans") / str(owner_id) / f"{uuid.uuid4()}.{file_format}"
    target = settings.upload_dir / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    sync_to_disk(target)
    return relative.as_posix(), digest


def delete_upload(relative: str) -> None:
    (settings.upload_dir / relative).unlink(missing_ok=True)
