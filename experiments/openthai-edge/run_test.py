"""Transcribe one audio file with OpenThai2.1 ASR Edge (ONNX) and time it.

The model gives no timestamps, so the audio is cut at pauses into pieces of at
most --max-piece seconds; each piece keeps its start/end time. That gives
sentence-level timestamps for the YouTube timeline.
"""
import argparse, json, os, resource, subprocess, sys, time

import numpy as np
from huggingface_hub import snapshot_download

REPO = "iapp/OpenThai2.1-ASR-Edge-20261205"
SR = 16000

p = argparse.ArgumentParser()
p.add_argument("audio")
p.add_argument("--head", default="tdt", choices=["tdt", "ctc"])
p.add_argument("--threads", type=int, default=4)
p.add_argument("--max-piece", type=float, default=25.0, help="longest piece in seconds")
p.add_argument("--min-pause", type=float, default=0.3, help="shortest pause to cut at, seconds")
args = p.parse_args()

t0 = time.time()
model_dir = snapshot_download(REPO, allow_patterns=["onnx/*"])
onnx_dir = os.path.join(model_dir, "onnx")
sys.path.insert(0, onnx_dir)
from edge_onnx import EdgeASR  # noqa: E402

asr = EdgeASR(onnx_dir, head=args.head, threads=args.threads)
t_load = time.time() - t0

# decode to 16 kHz mono float32
raw = subprocess.run(["ffmpeg", "-v", "error", "-i", args.audio, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                     check=True, capture_output=True).stdout
audio = np.frombuffer(raw, dtype=np.float32)
duration = len(audio) / SR


def split_at_pauses(x: np.ndarray) -> list[tuple[int, int]]:
    """Cut at the quietest 30 ms frames, keeping pieces under max_piece seconds."""
    hop = int(0.03 * SR)
    frames = len(x) // hop
    energy = np.sqrt(np.mean(x[: frames * hop].reshape(frames, hop) ** 2, axis=1) + 1e-12)
    quiet = energy < max(np.percentile(energy, 20) * 1.5, 1e-4)
    min_run = int(args.min_pause / 0.03)
    # candidate cut points: middle of every quiet run long enough
    cuts, run = [], 0
    for i, q in enumerate(quiet):
        run = run + 1 if q else 0
        if run == min_run:
            cuts.append(i - min_run // 2)
    pieces, start = [], 0
    max_frames = int(args.max_piece / 0.03)
    while start < frames:
        limit = start + max_frames
        if limit >= frames:
            pieces.append((start, frames))
            break
        inside = [c for c in cuts if start + max_frames // 3 < c <= limit]
        end = inside[-1] if inside else start + int(np.argmin(energy[start + max_frames // 2: limit])) + max_frames // 2
        pieces.append((start, end))
        start = end
    return [(a * hop, b * hop) for a, b in pieces]


t1 = time.time()
segments = []
for a, b in split_at_pauses(audio):
    piece = audio[a:b]
    if np.sqrt(np.mean(piece ** 2)) < 1e-4:  # silence only
        continue
    text = asr.transcribe(piece).strip()
    if text:
        segments.append({"start": round(a / SR, 2), "end": round(b / SR, 2), "text": text})
t_asr = time.time() - t1

peak_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024
name = f"{os.path.splitext(os.path.basename(args.audio))[0]}__openthai-edge-{args.head}"
os.makedirs("out", exist_ok=True)
report = {
    "model": REPO, "head": args.head, "threads": args.threads, "duration_s": round(duration, 1),
    "load_s": round(t_load, 1), "transcribe_s": round(t_asr, 1), "rtf": round(t_asr / duration, 3),
    "peak_rss_mb": round(peak_mb), "segments": segments,
}
with open(f"out/{name}.json", "w", encoding="utf-8") as f:
    json.dump(report, f, ensure_ascii=False, indent=1)
with open(f"out/{name}.txt", "w", encoding="utf-8") as f:
    for s in segments:
        f.write(f"[{s['start']:7.2f} - {s['end']:7.2f}] {s['text']}\n")
print(json.dumps({k: v for k, v in report.items() if k != "segments"}, ensure_ascii=False))
print(f"{len(segments)} segments -> out/{name}.txt")
