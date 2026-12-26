"""Time spent in each M-I-A-P stage of a practice recording, against the minutes in the plan.

Computed from what is already stored (transcript segments and the stage the LLM gave each one), so
older analyses get it without re-running. A stage's time runs from each of its segments to the start
of the next segment, so pauses (writing on the board, students working) count toward the stage they
fall in; speech alone would under-count. Advisory only: it is as good as the stage labels.
"""

from typing import Literal

STAGES = ("M", "I", "A", "P")
TOLERANCE = 0.2  # within 20% of the plan counts as on time
MIN_TOLERANCE_MIN = 1.0  # but a short stage may be off by a minute (a 3-minute stage, 30 s late, is fine)

Status = Literal["on_time", "over", "under", "missing", "no_plan"]


def stage_seconds(segments: list[dict], labels: list[str]) -> tuple[dict[str, float], dict[str, float]]:
    """Seconds in each stage, and the time it is first heard."""
    seconds = {c: 0.0 for c in STAGES}
    first: dict[str, float] = {}
    for i, (segment, label) in enumerate(zip(segments, labels, strict=False)):
        if label not in seconds:
            continue
        end = segments[i + 1]["start"] if i + 1 < len(segments) else segment["end"]
        seconds[label] += max(0.0, end - segment["start"])
        first.setdefault(label, segment["start"])
    return seconds, first


def status(planned_min: float | None, actual_min: float) -> Status:
    if not planned_min:
        return "no_plan"
    if actual_min <= 0:
        return "missing"
    diff = actual_min - planned_min
    if abs(diff) <= max(planned_min * TOLERANCE, MIN_TOLERANCE_MIN):
        return "on_time"
    return "over" if diff > 0 else "under"


def with_plan_minutes(stages: list[dict], structured: dict | None) -> list[dict]:
    """The analysed stages with the minutes the plan version says now: a student may add them after the analysis."""
    minutes = {s.get("code"): s.get("minutes") for s in (structured or {}).get("stages", [])}
    return [{**s, "planned_min": minutes.get(s["code"], s.get("planned_min"))} for s in stages]


def stage_timing(stages: list[dict], segments: list[dict], labels: list[str]) -> list[dict]:
    """One row per planned stage, in the plan's order."""
    seconds, first = stage_seconds(segments, labels)
    out = []
    for s in stages:
        code, planned = s["code"], s.get("planned_min")
        actual = round(seconds.get(code, 0.0) / 60, 1)
        out.append({"code": code, "planned_min": planned, "actual_min": actual,
                    "diff_min": round(actual - planned, 1) if planned else None,
                    "status": status(planned, actual), "start_s": first.get(code)})
    return out
