# Thai 4B LLMs for M-I-A-P plan matching (2026-12-08)

Same test as `llm-miap-compare-2026-12-08.md`: the Sakaeo P.6 plan (`experiments/llm-compare/sample_plan.json`),
the 3:44 clip transcribed by OpenThai2.1 ASR Edge, and 11 gold stage labels. Laptop CPU, Docker 5 GB,
Ollama, `format: json`, `think: false`, temperature 0, `keep_alive` on for the whole run.

| Model | Labels right | Label s | Review s | Total s |
|---|---|---|---|---|
| **scb10x/typhoon2.5-qwen3-4b** | **10/11 (91%)** | 354 | 289 | **643** |
| qwen3:4b | 8/11 (73%) | 407 | 508 | 916 |
| iapp/chinda-qwen3-4b | 5/11 (45%) | 318 | 242 | 560 |

Review quality (read by hand):
- **Typhoon2.5**: all four stages sensible; "missing" lists concrete plan items (e.g. video and
  location not explained in I, class presentation not seen in A); comments agree with the lists.
- **qwen3:4b**: labelled no segment as I, so stage I came out "none"; other stages fine.
- **Chinda**: labels mostly shifted one stage late; some reviews came back without a comment field.

Also measured: with `OLLAMA_KEEP_ALIVE=0` each call reloaded the model (~1m45s per call).
Keeping it loaded during a job cut the real pipeline run from 1173 s to 624 s (qwen3:4b), same output.

Real pipeline run with Typhoon2.5 on the same clip: 503 s for the LLM step (qwen3:4b: 624 s).

Decision: default model is Typhoon2.5-Qwen3-4B for both steps. One short clip is a small sample;
recheck on full 30-50 minute clips with instructor-labelled stages before the pilot.
