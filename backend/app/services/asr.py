"""Speech recognition engines. The pipeline only needs `transcribe(audio) -> segments`.

Default: OpenThai2.1 ASR Edge (iapp), ONNX build, TDT head. It runs on CPU at about
36x real time with <1 GB RAM (docs/results/openthai-edge-thai-2026-12-08.md). The model
has no timestamps, so audio is cut at pauses into short pieces that keep their times.
"""

from __future__ import annotations

import os
import subprocess
import sys
import threading
from collections.abc import Callable
from dataclasses import dataclass
from typing import Protocol

import numpy as np

SAMPLE_RATE = 16000
FRAME_S = 0.03


@dataclass
class Segment:
    start: float
    end: float
    text: str

    def as_dict(self) -> dict:
        return {"start": round(self.start, 2), "end": round(self.end, 2), "text": self.text}


class Engine(Protocol):
    name: str

    def transcribe_piece(self, samples: np.ndarray) -> str: ...


def load_audio(path: str) -> np.ndarray:
    """Any format ffmpeg reads -> 16 kHz mono float32."""
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-ac", "1", "-ar", str(SAMPLE_RATE), "-f", "f32le", "-"],
        check=True, capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32)


def split_at_pauses(audio: np.ndarray, max_piece_s: float = 15.0, min_pause_s: float = 0.3) -> list[tuple[int, int]]:
    """Sample ranges no longer than max_piece_s, cut in the middle of quiet stretches when possible."""
    hop = int(FRAME_S * SAMPLE_RATE)
    frames = len(audio) // hop
    if frames == 0:
        return [(0, len(audio))] if len(audio) else []
    energy = np.sqrt(np.mean(audio[: frames * hop].reshape(frames, hop) ** 2, axis=1) + 1e-12)
    quiet = energy < max(float(np.percentile(energy, 20)) * 1.5, 1e-4)
    min_run = max(1, int(min_pause_s / FRAME_S))
    cuts, run = [], 0
    for i, q in enumerate(quiet):
        run = run + 1 if q else 0
        if run == min_run:
            cuts.append(i - min_run // 2)
    max_frames = int(max_piece_s / FRAME_S)
    pieces, start = [], 0
    while start < frames:
        limit = start + max_frames
        if limit >= frames:
            pieces.append((start, frames))
            break
        inside = [c for c in cuts if start + max_frames // 3 < c <= limit]
        if inside:
            end = inside[-1]
        else:  # no pause: cut at the quietest frame in the second half
            half = start + max_frames // 2
            end = half + int(np.argmin(energy[half:limit]))
        pieces.append((start, end))
        start = end
    ranges = [(a * hop, b * hop) for a, b in pieces]
    ranges[-1] = (ranges[-1][0], len(audio))
    return ranges


def transcribe(audio: np.ndarray, engine: Engine, on_progress: Callable[[float], None] | None = None,
               max_piece_s: float = 15.0) -> list[Segment]:
    ranges = split_at_pauses(audio, max_piece_s=max_piece_s)
    segments: list[Segment] = []
    for i, (a, b) in enumerate(ranges):
        piece = audio[a:b]
        if len(piece) and float(np.sqrt(np.mean(piece**2))) >= 1e-4:
            text = " ".join(engine.transcribe_piece(piece).split())
            if text:
                segments.append(Segment(a / SAMPLE_RATE, b / SAMPLE_RATE, text))
        if on_progress:
            on_progress((i + 1) / len(ranges))
    return segments


class OpenThaiEdge:
    """iapp/OpenThai2.1-ASR-Edge via ONNX Runtime (no PyTorch)."""

    repo = "iapp/OpenThai2.1-ASR-Edge-20261205"
    name = "openthai2.1-asr-edge-20261205/tdt"

    def __init__(self, threads: int = 4, head: str = "tdt"):
        from huggingface_hub import snapshot_download

        onnx_dir = os.path.join(snapshot_download(self.repo, allow_patterns=["onnx/*"]), "onnx")
        if onnx_dir not in sys.path:
            sys.path.insert(0, onnx_dir)
        from edge_onnx import EdgeASR  # shipped with the model

        self.name = f"openthai2.1-asr-edge-20261205/{head}"
        self._asr = EdgeASR(onnx_dir, head=head, threads=threads)

    def transcribe_piece(self, samples: np.ndarray) -> str:
        return self._asr.transcribe(np.ascontiguousarray(samples, dtype=np.float32))


_engines: dict[str, Engine] = {}
_lock = threading.Lock()


def get_engine(name: str, threads: int = 4) -> Engine:
    """Load once per worker process; the model stays in memory between jobs."""
    with _lock:
        if name not in _engines:
            if name == "openthai-edge":
                _engines[name] = OpenThaiEdge(threads=threads)
            elif name == "openthai-edge-ctc":
                _engines[name] = OpenThaiEdge(threads=threads, head="ctc")
            else:
                raise ValueError(f"unknown ASR engine: {name}")
        return _engines[name]
