# PresentIQ

AI roleplay practice for workplace communication. Hold a turn-by-turn conversation with a persona (tough interviewer, skeptical client, teammate needing feedback), get rubric-based **content scores** with transcript evidence, and combine them with **delivery signals** in one report.

> Status: the roleplay loop, rubric scoring, grounded coach chat, per-user isolation, and session reports are implemented. The LLM-as-judge runs through OpenAI or Groq when a key is configured and falls back to deterministic rubric rules when no key is available. Evaluation numbers are **not** claimed until the eval suite is run.

## What is built

### Roleplay
- 3 personas, each with a goal, opening question, 4-turn limit and rubric:
  - Maya Chen — Tough interviewer (structure, specificity, communication, evidence)
  - Jordan Blake — Skeptical client (persuasion, evidence, clarity, objection handling)
  - Sam Rivera — Team member needing feedback (empathy, structure, actionability, clarity)
- `POST /session/{id}/turn` records an answer (audio or text), transcribes it, scores the content, and returns the persona's next question.
- Follow-up questions reference concrete details from the last answer.
- Sessions automatically finalize after the last turn, or can be ended early with `POST /session/{id}/complete`.

### Scoring
- **Delivery** (existing pipeline): eye contact, posture, head stability, restlessness, vocal variety, volume consistency, WPM, filler words, long pauses. Unmeasured signals are stored as `-1`, labelled “not measured”, and excluded from the score.
- **Content** (new): rubric judge returns a 1–5 score, a verbatim transcript quote, and a rationale per dimension.
  - LLM path validates that the quote actually appears in the transcript; invalid quotes fall back to a real sentence.
  - Rule-based fallback keeps the app usable without an API key.
- The report shows content rubric scores next to delivery scores.

### Grounded coach chat
- `POST /session/{id}/chat` with `{ "message": "Why was my pace bad at 0:25?" }`.
- Context includes turns, word timestamps, metrics, delivery gaps, rubric scores and timeline events.
- Responses include citations with turn index, absolute start/end time and a verbatim quote. Invalid LLM citations are rejected; without evidence the coach says so instead of guessing.
- Chat history is stored per session.

### Accounts and privacy
- JWT auth required on every data endpoint; no demo-user fallback.
- Sessions, turns, scores, transcripts and chat are scoped to the authenticated user. Another user receives `404` even with a valid session ID.
- bcrypt password hashes, upload type/size validation, data export, and password-confirmed account deletion.
- Raw camera frames are not uploaded. Audio is uploaded to your own backend for transcription; when an LLM provider is configured, transcripts are sent to that provider for scoring/chat.

## Tech stack

| Layer | What is used |
|---|---|
| **Frontend** | React 19, TypeScript, TanStack Start/Router/Query, Vite 7, Tailwind CSS 4, Radix/shadcn-style UI components, Framer Motion, Recharts, Zustand, Lucide icons |
| **Backend** | Python, FastAPI, Pydantic v2, SQLAlchemy 2 (SQLite by default, configurable via `DATABASE_URL`), Uvicorn, JWT (`python-jose`), bcrypt, python-multipart |
| **Speech & audio** | faster-whisper (word-level timestamps), librosa (pitch/volume), NumPy, SoundFile; browser Web Audio / MediaRecorder + WAV encoding |
| **On-device vision** | MediaPipe Tasks Vision (FaceLandmarker + PoseLandmarker) in the browser, WASM runtime served locally; derived scores only sent to the API |
| **LLM agents** | Provider-agnostic `LLMClient` supporting Groq (Llama 3.1) and OpenAI; deterministic rule fallbacks for dialogue, rubric judge and coaching |
| **RAG (optional)** | ChromaDB persistent vector store, sentence-transformers `all-MiniLM-L6-v2` embeddings, MMR retrieval, curated coaching knowledge notes, `/api/v1/ask` |
| **Training (optional)** | HuggingFace Transformers, PEFT/LoRA, TRL SFTTrainer, Datasets scripts in `backend/training/` (not run on the live request path) |
| **Auth & safety** | JWT-protected API, bcrypt password hashes, per-user ownership checks (404 across users), upload validation, data export, password-confirmed account deletion |
| **Testing & evals** | pytest (9 integration tests), TypeScript `tsc`, Vite build, custom `evals/` harness (50 guardrail prompts, 20-answer judge comparison, groundedness, latency) |
| **Deployment** | Currently local dev (`uvicorn` + Vite); Docker/CI/live deploy are next |

## Architecture

```text
Browser
  ├─ Roleplay UI: personas → record/text answer → show next persona turn
  ├─ TTS: SpeechSynthesis (optional)
  └─ Audio → WAV → POST /session/{id}/turn
                         │
                         ▼
FastAPI
  ├─ faster-whisper transcription (word timestamps)
  ├─ librosa acoustic metrics + speech metrics
  ├─ MetricFusionAgent (visual + acoustic + speech)
  ├─ ContentJudge → rubric scores + evidence quotes
  ├─ DialogueAgent → next persona question
  ├─ CoachingAgent → delivery feedback
  └─ CoachChatAgent → grounded answer + citations
                         │
                         ▼
SQLite: users, sessions, turns, metrics, feedback, content_scores, chat_messages, timeline
```

### LLM providers

The shared `LLMClient` supports OpenAI and Groq through the OpenAI-compatible API:

```bash
# Groq (zero-cost option)
LLM_PROVIDER=groq
GROQ_API_KEY=...
LLM_MODEL=llama-3.1-8b-instant

# OpenAI
LLM_PROVIDER=openai
OPENAI_API_KEY=...
LLM_MODEL=gpt-4o-mini
```

If no provider is configured, `DialogueAgent`, `ContentJudge` and `CoachChatAgent` use deterministic fallbacks. The report shows `rule-fallback` as the judge.

## Run locally

### Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env        # optional: add an LLM key
python -m uvicorn main:app --host 127.0.0.1 --port 8000
```

The backend uses a locally cached faster-whisper model (`base`, `tiny` or `small`). It prefers an already cached model and will not block a request on a model download when a cache exists.

### Frontend

```bash
cd frontend
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:5173, create an account, and choose **Roleplay**.

### Tests

```bash
cd backend
python3 -m pytest -q
```

Current tests cover auth enforcement, cross-user isolation, account deletion, the original solo-session pipeline, roleplay turn progression, content-score evidence, automatic completion, and grounded chat citations.

## API overview

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/auth/register`, `/auth/login` | Account creation / JWT |
| `GET` | `/personas` | Persona catalogue |
| `POST` | `/session` | Create solo or roleplay session (`persona_id`) |
| `GET` | `/session` / `/session/{id}` | Sessions / detailed report |
| `GET` | `/session/{id}/turns` | Ordered roleplay turns |
| `POST` | `/session/{id}/turn` | Submit answer → transcription, rubric, next turn |
| `POST` | `/session/{id}/complete` | End early / finalize assessment |
| `POST` | `/session/{id}/chat` | Grounded coach answer with citations |
| `GET` | `/session/{id}/chat` | Chat history |
| `GET` | `/analytics` | Delivery progress + recurring gaps |
| `GET` | `/auth/export` | Download account data |

## Evaluations

The harness lives in [`evals/`](evals/README.md):

```bash
# Deterministic fallback baseline (no API key)
python -m evals.run --suite all --provider fallback

# LLM run (set GROQ_API_KEY or OPENAI_API_KEY first)
python -m evals.run --suite all --provider configured --labels evals/human_labels.json
```

It covers:
- 50 adversarial guardrail prompts, checked with a regex classifier plus an optional LLM judge
- 20 mixed-quality answers for judge-vs-human agreement (human labels required first)
- 20 grounded coach-chat questions with citation quote/timestamp validation
- roleplay text-turn latency p50/p95

A fallback baseline was recorded in [`evals/results/fallback-baseline/report.md`](evals/results/fallback-baseline/report.md): 50/50 regex guardrail pass, 20/20 grounded answers, and 7.1ms/10.8ms p50/p95 text-turn latency. These are **fallback** numbers, not LLM-as-judge numbers, and must not be quoted as the LLM results. Judge-human agreement is pending manual labels; the harness will not invent them.

## Known limitations / next steps

- **LLM eval numbers are pending.** The harness is built, but real LLM guardrail results require an API key and human agreement requires filling `evals/human_labels.json` before looking at judge output.
- Guardrails currently combine prompt instructions, schema validation, quote validation and rule fallbacks; they have not yet been measured on the adversarial set.
- Alembic should replace the lightweight SQLite column migration before deploying multiple database revisions.
- Voice replies use browser `speechSynthesis`; mic auto-start after TTS is intentionally **not** automatic, because browser user-gesture policies make it unreliable. The roleplay UI supports recorded or typed answers.
- RAG is implemented as an optional knowledge base (filler words, pace norms, posture, eye contact, speech coaching, body language) with `/api/v1/ask` and optional retrieval inside coaching; it is not a STAR-guide/RAG rubric system, and it requires the ChromaDB/sentence-transformers dependencies and first-run embedding model. If unavailable, `/api/v1/ask` returns an explanatory message and sessions use deterministic fallbacks.
- `backend/training/` contains optional LoRA/fine-tuning scripts, but no fine-tuned model was trained or measured for this build. Cross-session memory is not implemented.
- `backend/main.py` also keeps compatibility routes under `/api/v1/auth` alongside the primary `/auth/*` endpoints; `/api/v1/ask` preserves the earlier knowledge-base Q&A endpoint.
