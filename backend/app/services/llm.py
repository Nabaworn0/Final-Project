"""Compare a transcript with an M-I-A-P lesson plan using a small LLM served by Ollama.

Two steps, so a 3-4B model can cope (see docs/results/llm-miap-compare-2026-12-08.md):
 1. label: each transcript segment -> M / I / A / P / O (other), 12 segments per call
 2. review: per planned stage, what was taught vs. the plan -> alignment, taught, missing, comment
Stage time spans and minutes come from the labels by code, not from the LLM.
"""

import json
import logging
import urllib.error
import urllib.request
from collections.abc import Callable

from ..config import settings

log = logging.getLogger(__name__)

STAGES = ("M", "I", "A", "P")
STAGE_TH = {"M": "ขั้นนำ/สร้างแรงจูงใจ", "I": "ขั้นให้เนื้อหา", "A": "ขั้นฝึกปฏิบัติ/ประยุกต์", "P": "ขั้นสรุป/ตรวจสอบความก้าวหน้า"}
ALIGNMENTS = ("high", "medium", "low", "none")
CHUNK = 12

LABEL_SCHEMA = {"type": "object", "properties": {"labels": {"type": "array", "items": {
    "type": "object", "properties": {"i": {"type": "integer"}, "stage": {"type": "string", "enum": ["M", "I", "A", "P", "O"]}},
    "required": ["i", "stage"]}}}, "required": ["labels"]}
REVIEW_SCHEMA = {"type": "object", "properties": {
    "alignment": {"type": "string", "enum": list(ALIGNMENTS)},
    "taught": {"type": "array", "items": {"type": "string"}},
    "missing": {"type": "array", "items": {"type": "string"}},
    "comment": {"type": "string"}}, "required": ["alignment", "taught", "missing", "comment"]}

REVIEW_SYSTEM = (
    "คุณเป็นผู้ช่วยอาจารย์นิเทศก์ เปรียบเทียบสิ่งที่นักศึกษาฝึกสอนวางแผนไว้ในขั้นหนึ่งกับสิ่งที่พูดจริงในห้อง\n"
    "ข้อความถอดเสียงอาจสะกดผิด ให้ตีความตามความหมาย ตอบเป็นภาษาไทย กระชับ เป็น JSON เท่านั้น\n"
    "alignment: high = ทำครบตามแผน, medium = ทำบางส่วน, low = ทำน้อยมาก, none = ไม่พบ"
)

# chat(model, system, user, schema) -> dict
ChatFn = Callable[[str, str, str, dict], dict]


class LLMError(RuntimeError):
    pass


def _post(path: str, body: dict, timeout: float) -> dict:
    req = urllib.request.Request(f"{settings.ollama_url}{path}", data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


def _ensure_model(model: str) -> None:
    try:
        tags = _post_get("/api/tags")
    except OSError as exc:
        raise LLMError(f"ติดต่อ Ollama ไม่ได้ ({settings.ollama_url}): {exc}") from exc
    names = {m.get("name") for m in tags.get("models", [])}
    if model not in names and f"{model}:latest" not in names:
        log.info("pulling %s", model)
        _post("/api/pull", {"model": model, "stream": False}, timeout=3600)


def _post_get(path: str) -> dict:
    with urllib.request.urlopen(f"{settings.ollama_url}{path}", timeout=30) as r:
        return json.load(r)


_ready: set[str] = set()


def ollama_chat(model: str, system: str, user: str, schema: dict) -> dict:
    """One Ollama call. format=json with the schema in the prompt: schema mode trips qwen3's grammar."""
    if model not in _ready:
        _ensure_model(model)
        _ready.add(model)
    body = {
        "model": model, "stream": False, "format": "json",
        # stay loaded between the calls of one job (reloading took ~1m45s per call); unload() frees it after
        "keep_alive": "10m",
        "options": {"temperature": 0, "num_ctx": 4096},
        "messages": [
            {"role": "system", "content": system + "\nรูปแบบ JSON ที่ต้องตอบ: " + json.dumps(schema, ensure_ascii=False)},
            {"role": "user", "content": user},
        ],
    }
    if "qwen3" in model or "chinda" in model:
        body["think"] = False  # reasoning off: much faster, enough here
    try:
        out = _post("/api/chat", body, timeout=settings.llm_timeout_s)
    except urllib.error.HTTPError as exc:
        raise LLMError(f"Ollama ตอบผิดพลาด {exc.code}: {exc.read()[:300]!r}") from exc
    except OSError as exc:
        raise LLMError(f"ติดต่อ Ollama ไม่ได้: {exc}") from exc
    text = out.get("message", {}).get("content", "")
    try:
        return json.loads(text[text.find("{"): text.rfind("}") + 1])
    except json.JSONDecodeError:
        log.warning("LLM returned invalid JSON: %.300s", text)
        return {}


def unload(model: str) -> None:
    """Free the model's memory so the next job's ASR model fits."""
    try:
        _post("/api/generate", {"model": model, "keep_alive": 0}, timeout=60)
    except OSError as exc:
        log.warning("could not unload %s: %s", model, exc)


def mmss(s: float) -> str:
    return f"{int(s // 60):02d}:{int(s % 60):02d}"


def _plan_text(plan: dict) -> str:
    return "\n".join(
        f"{s['code']} ({STAGE_TH[s['code']]}, {s.get('minutes') or '?'} นาที): {s.get('content', '')}"
        for s in plan.get("stages", []) if s.get("code") in STAGE_TH
    )


def label_segments(segments: list[dict], plan: dict, chat: ChatFn, model: str,
                   on_progress: Callable[[float], None] | None = None) -> list[str]:
    system = (
        "คุณเป็นผู้ช่วยวิเคราะห์การสอนตามรูปแบบ MIAP ของภาควิชาคอมพิวเตอร์ศึกษา\n"
        "ข้อความถอดเสียงมาจากระบบรู้จำเสียงอัตโนมัติ อาจสะกดผิดและไม่มีวรรคตอน\n"
        "ให้ระบุว่าแต่ละช่วงคำพูดอยู่ในขั้นใดของแผนการสอน: M, I, A, P หรือ O (ไม่เกี่ยวกับขั้นใด)\n"
        "ตอบเป็น JSON เท่านั้น ระบุครบทุกหมายเลข\n\nแผนการสอน:\n" + _plan_text(plan)
    )
    labels = ["O"] * len(segments)
    for start in range(0, len(segments), CHUNK):
        chunk = range(start, min(start + CHUNK, len(segments)))
        user = "ช่วงคำพูด:\n" + "\n".join(
            f"[{i}] ({mmss(segments[i]['start'])}-{mmss(segments[i]['end'])}) {segments[i]['text']}" for i in chunk)
        result = chat(model, system, user, LABEL_SCHEMA)
        for item in result.get("labels", []) if isinstance(result, dict) else []:
            if not isinstance(item, dict):
                continue
            i, stage = item.get("i"), str(item.get("stage", "O")).strip().upper()[:1]
            if isinstance(i, int) and i in chunk:
                labels[i] = stage if stage in STAGES else "O"
        if on_progress:
            on_progress(chunk.stop / len(segments))
    return labels


def _strings(value) -> list[str]:
    if isinstance(value, str):
        return [value] if value.strip() else []
    if isinstance(value, list):
        return [str(v).strip() for v in value if str(v).strip()][:10]
    return []


def review_stages(segments: list[dict], labels: list[str], plan: dict, chat: ChatFn, model: str,
                  on_progress: Callable[[float], None] | None = None) -> list[dict]:
    planned = [s for s in plan.get("stages", []) if s.get("code") in STAGE_TH]
    out = []
    for n, s in enumerate(planned, 1):
        idx = [i for i, label in enumerate(labels) if label == s["code"]]
        actual_s = sum(segments[i]["end"] - segments[i]["start"] for i in idx)
        stage = {
            "code": s["code"], "planned_min": s.get("minutes"), "actual_min": round(actual_s / 60, 1),
            "start_s": segments[idx[0]]["start"] if idx else None, "end_s": segments[idx[-1]]["end"] if idx else None,
            "segment_count": len(idx),
        }
        if idx:
            spoken = "\n".join(f"({mmss(segments[i]['start'])}) {segments[i]['text']}" for i in idx)
            review = chat(model, REVIEW_SYSTEM,
                          f"ขั้น {s['code']} ({STAGE_TH[s['code']]})\nแผน: {s.get('content', '')}\n\nคำพูดจริง:\n{spoken}",
                          REVIEW_SCHEMA)
            review = review if isinstance(review, dict) else {}
            alignment = str(review.get("alignment", "")).lower()
            stage |= {"alignment": alignment if alignment in ALIGNMENTS else "low",
                      "taught": _strings(review.get("taught")), "missing": _strings(review.get("missing")),
                      "comment": str(review.get("comment") or "").strip()}
        else:  # nothing to ask the model about
            stage |= {"alignment": "none", "taught": [], "missing": [s.get("content", "")] if s.get("content") else [],
                      "comment": "ไม่พบช่วงคำพูดที่ตรงกับขั้นนี้"}
        out.append(stage)
        if on_progress:
            on_progress(n / len(planned))
    return out
