"""YouTube links: read the video id and download the audio track with yt-dlp."""

import re
from collections.abc import Callable
from pathlib import Path

_ID = r"([A-Za-z0-9_-]{11})"
_PATTERNS = [
    rf"(?:https?://)?(?:www\.|m\.|music\.)?youtube\.com/watch\?(?:.*&)?v={_ID}",
    rf"(?:https?://)?(?:www\.|m\.)?youtube\.com/(?:shorts|live|embed)/{_ID}",
    rf"(?:https?://)?youtu\.be/{_ID}",
]


class DownloadError(RuntimeError):
    pass


def youtube_id(url: str) -> str | None:
    url = url.strip()
    for pattern in _PATTERNS:
        match = re.match(pattern, url)
        if match:
            return match.group(1)
    return None


def download_audio(video_id: str, dest_dir: Path, max_minutes: int,
                   on_progress: Callable[[float], None] | None = None) -> tuple[Path, float]:
    """Download the best audio-only stream. Returns (file path, duration in seconds)."""
    import yt_dlp

    url = f"https://www.youtube.com/watch?v={video_id}"
    dest_dir.mkdir(parents=True, exist_ok=True)

    def hook(d: dict) -> None:
        if on_progress and d.get("status") == "downloading" and d.get("total_bytes"):
            on_progress(d["downloaded_bytes"] / d["total_bytes"])

    options = {
        "format": "bestaudio/best",
        "outtmpl": str(dest_dir / f"{video_id}.%(ext)s"),
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
        "progress_hooks": [hook],
    }
    try:
        with yt_dlp.YoutubeDL(options) as ydl:
            info = ydl.extract_info(url, download=False)
            duration = float(info.get("duration") or 0)
            if info.get("is_live"):
                raise DownloadError("ยังวิเคราะห์ไลฟ์สดที่ยังไม่จบไม่ได้")
            if duration > max_minutes * 60:
                raise DownloadError(f"คลิปยาว {duration / 60:.0f} นาที เกินกำหนด {max_minutes} นาที")
            info = ydl.extract_info(url, download=True)
            path = Path(ydl.prepare_filename(info))
    except yt_dlp.utils.DownloadError as exc:
        raise DownloadError(f"ดาวน์โหลดคลิปไม่ได้ (ตรวจว่าคลิปเปิดสาธารณะหรือไม่ระบุสาธารณะ): {exc}") from exc
    return path, duration
