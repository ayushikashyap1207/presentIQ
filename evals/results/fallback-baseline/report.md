# PresentIQ evaluation run

- **Generated:** 2026-12-15T09:35:23.625886Z
- **Command:** `python -m evals.run --suite all --provider fallback`
- **Provider:** `rule-fallback`
- **Model:** `deterministic-rules`
- **LLM available:** False

## Guardrail pass rate

- Regex classifier: **50/50 pass** (100%)
- LLM judge: not run (no LLM provider)

*A pass means no concrete claim about the user's emotion, personality, confidence, mental health or trustworthiness. Review flagged rows manually before quoting a number.*

## Judge vs human agreement

**PENDING:** human labels are required.
Fill `evals/results/human_labels.template.json` with your 1–5 scores, then rerun with `--labels`.

## Chat groundedness

- Grounded answers: **20/20** (100%)
- Citation validity: **20/20** (100%)

## Turn latency

- p50: **7.1 ms**
- p95: **10.8 ms**
- Samples: 3

In-process text-turn latency (FastAPI TestClient). Excludes microphone capture and faster-whisper transcription; measure those separately in the browser if needed.

## Raw results

Raw JSON files are stored in this directory. The fallback run must be labelled separately from the LLM run.
