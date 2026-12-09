"""Long stages are reviewed in pieces that fit the model's context, then merged."""

from app.services import llm

PLAN = {"stages": [{"code": "I", "minutes": 30, "content": "อธิบายตัวแปร ชนิดข้อมูล และการรับค่า"}]}


def _segments(n: int, chars: int = 150) -> list[dict]:
    return [{"start": i * 12.0, "end": i * 12.0 + 12, "text": "ก" * chars} for i in range(n)]


class Recorder:
    def __init__(self, merged: dict | None = None):
        self.calls: list[tuple[str, str]] = []
        self.merged = merged

    def __call__(self, model, system, user, schema):
        self.calls.append((system, user))
        if system == llm.MERGE_SYSTEM:
            return self.merged or {}
        k = sum(1 for s, _ in self.calls if s == llm.REVIEW_SYSTEM)
        return {"alignment": "medium" if k == 1 else "high", "taught": [f"เรื่อง {k}", "ตัวแปร"],
                "missing": ["การรับค่า"] if k == 1 else ["ตัวแปร"], "comment": f"ท่อน {k}"}


def test_pieces_respect_the_limit():
    lines = ["x" * 100] * 50
    pieces = llm._pieces(lines, limit=1000)
    assert sum(len(p) for p in pieces) == 50
    assert all(sum(len(line) + 1 for line in p) <= 1000 for p in pieces)
    assert llm._pieces(["y" * 5000], limit=1000) == [["y" * 5000]]  # one oversized line stays whole


def test_short_stage_is_one_call():
    chat = Recorder()
    out = llm.review_stages(_segments(10), ["I"] * 10, PLAN, chat, "m")
    assert len(chat.calls) == 1
    assert out[0]["alignment"] == "medium" and out[0]["segment_count"] == 10


def test_long_stage_is_split_and_merged():
    segs = _segments(150)  # 30 minutes of speech, ~23k characters
    chat = Recorder(merged={"alignment": "high", "taught": ["ตัวแปร", "ชนิดข้อมูล"], "missing": [],
                            "comment": "ครบตามแผน"})
    out = llm.review_stages(segs, ["I"] * 150, PLAN, chat, "m")

    reviews = [u for s, u in chat.calls if s == llm.REVIEW_SYSTEM]
    merges = [u for s, u in chat.calls if s == llm.MERGE_SYSTEM]
    assert len(reviews) > 1 and len(merges) == 1
    for user in reviews:  # every prompt fits the context: piece + plan header stays small
        assert len(user) < llm.REVIEW_PIECE_CHARS + 500
    assert "ท่อนที่ 1:" in merges[0] and f"ท่อนที่ {len(reviews)}:" in merges[0]
    assert out[0]["alignment"] == "high" and out[0]["comment"] == "ครบตามแผน"
    assert out[0]["actual_min"] == 30.0


def test_merge_falls_back_when_the_merge_call_fails():
    chat = Recorder(merged={})
    out = llm.review_stages(_segments(150), ["I"] * 150, PLAN, chat, "m")[0]
    assert out["alignment"] == "high"  # best piece
    assert "ตัวแปร" in out["taught"] and "ตัวแปร" not in out["missing"]  # taught somewhere -> not missing
    assert "การรับค่า" in out["missing"]


def test_long_plan_text_is_clipped():
    plan = {"stages": [{"code": c, "minutes": 10, "content": "ข" * 5000} for c in "MIAP"]}
    assert len(llm._plan_text(plan)) < llm.PLAN_CHARS + 400
