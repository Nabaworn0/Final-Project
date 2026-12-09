"""Compare small LLMs (Ollama) on matching a transcript to an M-I-A-P lesson plan.

Two steps, chosen so 3-4B models can cope:
 1. label: each transcript segment -> M / I / A / P / O (other), in chunks
 2. review: per stage, what was taught vs. the plan -> alignment + missing items
Stage time spans and minutes come from the labels by code, not from the LLM.

python run_test.py --model qwen2.5:3b --plan sample_plan.json --transcript t.json --gold gold_labels.json
"""
import argparse, json, os, time, urllib.request

p = argparse.ArgumentParser()
p.add_argument("--model", required=True)
p.add_argument("--plan", default="sample_plan.json")
p.add_argument("--transcript", default="/transcripts/clip_full__openthai-edge-tdt.json")
p.add_argument("--gold", default="gold_labels.json")
p.add_argument("--host", default=os.environ.get("OLLAMA_HOST", "http://localhost:11434"))
p.add_argument("--chunk", type=int, default=12)
p.add_argument("--format", default="schema", choices=["schema", "json", "none"],
               help="schema: Ollama JSON schema; json: any JSON; none: read JSON from the text (models whose grammar fails)")
args = p.parse_args()

plan = json.load(open(args.plan, encoding="utf-8"))
segments = json.load(open(args.transcript, encoding="utf-8"))["segments"]
gold = json.load(open(args.gold, encoding="utf-8"))["labels"]
STAGE_TH = {"M": "ขั้นนำ/สร้างแรงจูงใจ", "I": "ขั้นให้เนื้อหา", "A": "ขั้นฝึกปฏิบัติ/ประยุกต์", "P": "ขั้นสรุป/ตรวจสอบความก้าวหน้า"}
calls = []


def chat(system: str, user: str, schema: dict) -> dict:
    body = {"model": args.model, "stream": False, "keep_alive": "10m",
            "options": {"temperature": 0, "num_ctx": 4096},
            "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}]}
    if "qwen3" in args.model or "chinda" in args.model:
        body["think"] = False  # reasoning off: much faster, enough for labelling
    if args.format != "none":
        body["format"] = schema if args.format == "schema" else "json"
    if args.format != "schema":
        body["messages"][0]["content"] += "\nรูปแบบ JSON ที่ต้องตอบ: " + json.dumps(schema, ensure_ascii=False)
    req = urllib.request.Request(f"{args.host}/api/chat", data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    t = time.time()
    with urllib.request.urlopen(req, timeout=1800) as r:
        out = json.load(r)
    calls.append({"seconds": round(time.time() - t, 1), "prompt_tokens": out.get("prompt_eval_count"),
                  "output_tokens": out.get("eval_count"),
                  "tokens_per_s": round(out["eval_count"] / (out["eval_duration"] / 1e9), 1) if out.get("eval_duration") else None})
    try:
        text = out["message"]["content"]
        return json.loads(text[text.find("{"): text.rfind("}") + 1])
    except json.JSONDecodeError:
        return {"_invalid_json": out["message"]["content"][:500]}


def mmss(s: float) -> str:
    return f"{int(s // 60):02d}:{int(s % 60):02d}"


plan_text = "\n".join(f"{s['code']} ({STAGE_TH[s['code']]}, {s['minutes']} นาที): {s['content']}" for s in plan["stages"])

# ---- step 1: label segments
LABEL_SYSTEM = (
    "คุณเป็นผู้ช่วยวิเคราะห์การสอนตามรูปแบบ MIAP ของภาควิชาคอมพิวเตอร์ศึกษา\n"
    "ข้อความถอดเสียงมาจากระบบรู้จำเสียงอัตโนมัติ อาจสะกดผิดและไม่มีวรรคตอน\n"
    "ให้ระบุว่าแต่ละช่วงคำพูดอยู่ในขั้นใดของแผนการสอน: M, I, A, P หรือ O (ไม่เกี่ยวกับขั้นใด)\n"
    "ตอบเป็น JSON เท่านั้น ระบุครบทุกหมายเลข\n\nแผนการสอน:\n" + plan_text
)
LABEL_SCHEMA = {"type": "object", "properties": {"labels": {"type": "array", "items": {
    "type": "object", "properties": {"i": {"type": "integer"}, "stage": {"type": "string", "enum": ["M", "I", "A", "P", "O"]}},
    "required": ["i", "stage"]}}}, "required": ["labels"]}

labels: dict[int, str] = {}
t0 = time.time()
for start in range(0, len(segments), args.chunk):
    chunk = list(enumerate(segments))[start:start + args.chunk]
    user = "ช่วงคำพูด:\n" + "\n".join(f"[{i}] ({mmss(s['start'])}-{mmss(s['end'])}) {s['text']}" for i, s in chunk)
    result = chat(LABEL_SYSTEM, user, LABEL_SCHEMA)
    for item in result.get("labels", []):
        if isinstance(item, dict) and item.get("i") in range(len(segments)):
            labels[item["i"]] = item.get("stage", "O")
t_label = time.time() - t0
predicted = [labels.get(i, "?") for i in range(len(segments))]
accuracy = sum(a == b for a, b in zip(predicted, gold)) / len(gold)

# ---- spans by code
spans = {}
for i, stage in enumerate(predicted):
    if stage in STAGE_TH:
        spans.setdefault(stage, []).append(i)

# ---- step 2: review each planned stage
REVIEW_SYSTEM = (
    "คุณเป็นผู้ช่วยอาจารย์นิเทศก์ เปรียบเทียบสิ่งที่นักศึกษาฝึกสอนวางแผนไว้ในขั้นหนึ่งกับสิ่งที่พูดจริงในห้อง\n"
    "ข้อความถอดเสียงอาจสะกดผิด ให้ตีความตามความหมาย ตอบเป็นภาษาไทย กระชับ เป็น JSON เท่านั้น\n"
    "alignment: high = ทำครบตามแผน, medium = ทำบางส่วน, low = ทำน้อยมาก, none = ไม่พบ"
)
REVIEW_SCHEMA = {"type": "object", "properties": {
    "alignment": {"type": "string", "enum": ["high", "medium", "low", "none"]},
    "taught": {"type": "array", "items": {"type": "string"}},
    "missing": {"type": "array", "items": {"type": "string"}},
    "comment": {"type": "string"}}, "required": ["alignment", "taught", "missing", "comment"]}

t1 = time.time()
stages = []
for s in plan["stages"]:
    idx = spans.get(s["code"], [])
    spoken = "\n".join(f"({mmss(segments[i]['start'])}) {segments[i]['text']}" for i in idx) or "(ไม่พบช่วงคำพูดของขั้นนี้)"
    review = chat(REVIEW_SYSTEM, f"ขั้น {s['code']} ({STAGE_TH[s['code']]})\nแผน: {s['content']}\n\nคำพูดจริง:\n{spoken}", REVIEW_SCHEMA)
    actual_s = sum(segments[i]["end"] - segments[i]["start"] for i in idx)
    stages.append({"code": s["code"], "planned_min": s["minutes"], "actual_min": round(actual_s / 60, 1),
                   "start": mmss(segments[idx[0]]["start"]) if idx else None, "end": mmss(segments[idx[-1]]["end"]) if idx else None,
                   **review})
t_review = time.time() - t1

report = {"model": args.model, "label_s": round(t_label, 1), "review_s": round(t_review, 1),
          "total_s": round(t_label + t_review, 1), "label_accuracy": round(accuracy, 2),
          "predicted": predicted, "gold": gold, "calls": calls, "stages": stages}
os.makedirs("out", exist_ok=True)
name = args.model.replace(":", "_").replace("/", "_")
json.dump(report, open(f"out/{name}.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(json.dumps({k: report[k] for k in ("model", "label_s", "review_s", "total_s", "label_accuracy", "predicted")}, ensure_ascii=False))
