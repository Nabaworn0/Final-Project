"""WhisperX Thai test: transcribe + align one audio file, record timing.

usage: python run_test.py audio/clip.mp3 [--model small] [--align airesearch/wav2vec2-large-xlsr-53-th]
"""
import argparse, json, os, time

import whisperx

p = argparse.ArgumentParser()
p.add_argument("audio")
p.add_argument("--model", default="small")
p.add_argument("--align", default="airesearch/wav2vec2-large-xlsr-53-th")
p.add_argument("--compute", default="int8")
p.add_argument("--batch", type=int, default=4)
a = p.parse_args()

t0 = time.perf_counter()
audio = whisperx.load_audio(a.audio)
duration = len(audio) / 16000

t1 = time.perf_counter()
model = whisperx.load_model(a.model, "cpu", compute_type=a.compute, language="th")
t_load = time.perf_counter() - t1

t2 = time.perf_counter()
result = model.transcribe(audio, batch_size=a.batch, language="th")
t_asr = time.perf_counter() - t2
del model
import gc; gc.collect()

t3 = time.perf_counter()
align_model, meta = whisperx.load_align_model(language_code="th", device="cpu", model_name=a.align)
aligned = whisperx.align(result["segments"], align_model, meta, audio, "cpu", return_char_alignments=False)
t_align = time.perf_counter() - t3

name = os.path.splitext(os.path.basename(a.audio))[0]
tag = a.model.replace("/", "_")
os.makedirs("out", exist_ok=True)
report = {
    "audio": a.audio, "audio_seconds": round(duration, 1),
    "model": a.model, "compute_type": a.compute, "batch_size": a.batch, "align_model": a.align,
    "seconds": {"load_model": round(t_load, 1), "transcribe": round(t_asr, 1), "align": round(t_align, 1),
                "total": round(time.perf_counter() - t0, 1)},
    "real_time_factor": round((t_asr + t_align) / duration, 2),
    "segments": aligned["segments"],
}
with open(f"out/{name}__{tag}.json", "w", encoding="utf-8") as f:
    json.dump(report, f, ensure_ascii=False, indent=1)
with open(f"out/{name}__{tag}.txt", "w", encoding="utf-8") as f:
    for s in aligned["segments"]:
        f.write(f"[{s['start']:7.2f} - {s['end']:7.2f}] {s['text'].strip()}\n")
print(json.dumps({k: v for k, v in report.items() if k != "segments"}, ensure_ascii=False, indent=1))
