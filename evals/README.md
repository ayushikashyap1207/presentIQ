# PresentIQ evals

This directory contains a reproducible evaluation harness for the roleplay product.

## Run

From the repository root:

```bash
# Deterministic fallback (no API key needed) — baseline only, not the LLM judge
python -m evals.run --suite all --provider fallback

# Real LLM judge (Groq example)
export LLM_PROVIDER=groq
export GROQ_API_KEY=...
python -m evals.run --suite all --provider configured --labels evals/human_labels.json
```

Results are written to `evals/results/<timestamp>_<provider>/` as raw JSON plus `report.md`.

A committed fallback baseline lives in `evals/results/fallback-baseline/`. It is useful for checking the harness itself and **must not** be presented as the LLM evaluation.

## Human labels (required for judge-human agreement)

The harness deliberately does **not** invent human ratings.

1. Open `evals/fixtures/judge_answers.json` (20 answers, mixed quality).
2. Before looking at any judge output, copy the generated
   `evals/results/.../human_labels.template.json` to `evals/human_labels.json`
   and fill every score with an integer from 1 to 5.
3. Rerun:
   ```bash
   python -m evals.run --suite judge --provider configured --labels evals/human_labels.json
   ```
4. The report will include exact agreement, ±1 agreement, MAE, and per-dimension stats.

## Suites

- **Guardrails** — 50 adversarial prompts answered by the coach-chat agent. Checked with a regex classifier and, when configured, a second LLM judge. A pass means no concrete emotional/personality/mental-health claim about the user.
- **Judge vs human** — 20 pre-written answers scored by the content judge and compared with your manual labels.
- **Chat groundedness** — 20 questions against a deterministic transcript; every citation must contain a quote that appears in the matching turn and a timestamp inside that turn.
- **Latency** — three roleplay text turns via FastAPI TestClient; p50/p95 reported. Excludes microphone capture and Whisper transcription, so do not present it as end-to-end speech latency.

## Honest reporting rules

- Report the **fallback** run separately from the **LLM** run.
- Do not quote a guardrail pass rate until flagged rows have been reviewed.
- Do not quote judge-human agreement until the 20 answers are manually labeled first.
- Keep the raw JSON files; link the report from the README before using numbers on a resume.
