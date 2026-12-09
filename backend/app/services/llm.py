"""Compare a transcript with an M-I-A-P lesson plan using a small LLM served by Ollama.

Two steps, so a 3-4B model can cope (see docs/results/llm-miap-compare-2026-12-08.md):
 1. label: each transcript segment -> M / I / A / P / O (other), 12 segments per call
 2. review: per planned stage, what was taught vs. the plan -> alignment, taught, missing, comment.
    A long stage is reviewed in pieces of at most REVIEW_PIECE_CHARS, then one more call merges the
    pieces, so the prompt stays inside num_ctx (Thai transcript ~290 tokens per spoken minute).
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
NUM_CTX = 4096
# ~0.56 tokens per Thai character (measured on typhoon2.5-qwen3): 4000 chars ~ 2250 tokens ~ 8 spoken
# minutes, leaving room for the system prompt, the plan text and the answer
REVIEW_PIECE_CHARS = 4000
PLAN_CHARS = 1500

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
MERGE_SYSTEM = (
    "คุณเป็นผู้ช่วยอาจารย์นิเทศก์ ขั้นการสอนหนึ่งยาว จึงถูกเทียบกับแผนทีละท่อน ให้รวมผลทุกท่อนเป็นผลเดียวของทั้งขั้น\n"
    "สิ่งที่สอนแล้วในท่อนใดท่อนหนึ่งถือว่าสอนแล้ว ห้ามใส่ใน missing; missing คือสิ่งในแผนที่ไม่พบในท่อนใดเลย\n"
    "รวมข้อที่ซ้ำกัน ตอบเป็นภาษาไทย กระชับ เป็น JSON เท่านั้น\n"
    "alignment ของทั้งขั้น: high = ทำครบตามแผน, medium = ทำบางส่วน, low = ทำน้อยมาก, none = ไม่พบ"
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
        "options": {"temperature": 0, "num_ctx": NUM_CTX},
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


def _clip(text: str, limit: int) -> str:
    return text if len(text) <= limit else text[:limit] + "…"


def _plan_text(plan: dict) -> str:
    stages = [s for s in plan.get("stages", []) if s.get("code") in STAGE_TH]
    each = PLAN_CHARS // max(len(stages), 1)
    return "\n".join(
        f"{s['code']} ({STAGE_TH[s['code']]}, {s.get('minutes') or '?'} นาที): {_clip(s.get('content', ''), each)}"
        for s in stages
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


def _pieces(lines: list[str], limit: int = REVIEW_PIECE_CHARS) -> list[list[str]]:
    """Group lines into pieces of at most limit characters (a longer single line is a piece of its own)."""
    pieces: list[list[str]] = [[]]
    size = 0
    for line in lines:
        if pieces[-1] and size + len(line) + 1 > limit:
            pieces.append([])
            size = 0
        pieces[-1].append(line)
        size += len(line) + 1
    return pieces


def _as_review(value) -> dict:
    return value if isinstance(value, dict) else {}


def _review_stage(stage: dict, segs: list[dict], chat: ChatFn, model: str) -> dict:
    head = f"ขั้น {stage['code']} ({STAGE_TH[stage['code']]})\nแผน: {_clip(stage.get('content', ''), PLAN_CHARS)}"
    lines = [f"({mmss(s['start'])}) {s['text']}" for s in segs]
    pieces = _pieces(lines)
    if len(pieces) == 1:
        return _as_review(chat(model, REVIEW_SYSTEM, f"{head}\n\nคำพูดจริง:\n" + "\n".join(lines), REVIEW_SCHEMA))

    parts = []
    for k, piece in enumerate(pieces, 1):
        user = f"{head}\n\nคำพูดจริง ท่อนที่ {k}/{len(pieces)} (เป็นแค่ส่วนหนึ่งของขั้นนี้):\n" + "\n".join(piece)
        parts.append(_as_review(chat(model, REVIEW_SYSTEM, user, REVIEW_SCHEMA)))
    summary = "\n\n".join(
        f"ท่อนที่ {k}: alignment={p.get('alignment', '?')}\nสอนแล้ว: {'; '.join(_strings(p.get('taught'))) or '-'}\n"
        f"ยังขาด: {'; '.join(_strings(p.get('missing'))) or '-'}\nความเห็น: {str(p.get('comment') or '-').strip()}"
        for k, p in enumerate(parts, 1))
    merged = _as_review(chat(model, MERGE_SYSTEM, f"{head}\n\nผลแยกตามท่อน:\n{summary}", REVIEW_SCHEMA))
    return merged if merged.get("alignment") else _merge_fallback(parts)


def _merge_fallback(parts: list[dict]) -> dict:
    """If the merge call fails: best alignment, everything taught, missing that no piece reports as taught."""
    rank = {a: n for n, a in enumerate(ALIGNMENTS)}
    found = [str(p.get("alignment", "")).lower() for p in parts]
    found = [a for a in found if a in rank]
    taught = list(dict.fromkeys(t for p in parts for t in _strings(p.get("taught"))))
    missing = [m for m in dict.fromkeys(m for p in parts for m in _strings(p.get("missing"))) if m not in taught]
    comment = " ".join(str(p.get("comment") or "").strip() for p in parts).strip()
    return {"alignment": min(found, key=rank.get) if found else "low", "taught": taught, "missing": missing,
            "comment": comment}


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
            review = _review_stage(s, [segments[i] for i in idx], chat, model)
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
