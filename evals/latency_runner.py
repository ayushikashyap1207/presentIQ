#!/usr/bin/env python3
"""Measure in-process roleplay text-turn latency with FastAPI TestClient.

Runs in a fresh process so the temporary SQLite database is isolated from the
main evaluation process. Prints one JSON object as its final stdout line.
"""
import json
import os
import statistics
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
sys.path.insert(0, str(BACKEND))
os.chdir(BACKEND)

DB_PATH = BACKEND / "evals_latency.db"
if DB_PATH.exists():
    DB_PATH.unlink()
os.environ["DATABASE_URL"] = f"sqlite:///{DB_PATH}"
os.environ.setdefault("JWT_SECRET_KEY", "latency-eval-secret")

from fastapi.testclient import TestClient  # noqa: E402
from main import app  # noqa: E402

ANSWERS = [
    "In my last role I led a payments migration. I mapped dependencies, moved 12 million records in batches and reduced downtime to four minutes.",
    "The hardest trade-off was limiting the first release to the three highest-volume services to reduce risk while covering 78 percent of traffic.",
    "Two engineers disagreed with the sequence. I ran a review, showed the rollback plan and gave them ownership of verification.",
]


def pct(values, q):
    if not values:
        return None
    ordered = sorted(values)
    index = min(len(ordered) - 1, int(round((len(ordered) - 1) * q)))
    return round(ordered[index], 1)


def main() -> None:
    client = TestClient(app)
    email = f"latency-{int(time.time() * 1000)}@presentiq.com"
    register = client.post("/auth/register", json={
        "email": email,
        "full_name": "Latency Eval",
        "password": "password123",
    })
    if register.status_code not in (201, 400):
        raise SystemExit(f"register failed: {register.status_code} {register.text}")
    login = client.post("/auth/login", data={"username": email, "password": "password123"})
    token = login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    created = client.post(
        "/session",
        json={"title": "Latency roleplay", "mode": "roleplay", "persona_id": "tough_interviewer"},
        headers=headers,
    )
    if created.status_code != 200:
        raise SystemExit(f"create failed: {created.status_code} {created.text}")
    session_id = created.json()["id"]

    latencies = []
    statuses = []
    for index, answer in enumerate(ANSWERS):
        started = time.perf_counter()
        response = client.post(
            f"/session/{session_id}/turn",
            data={
                "text": answer,
                "start_seconds": str(index * 15),
                "visual_metrics": "{}",
            },
            headers=headers,
        )
        elapsed_ms = (time.perf_counter() - started) * 1000
        statuses.append(response.status_code)
        if response.status_code != 200:
            raise SystemExit(f"turn failed: {response.status_code} {response.text}")
        latencies.append(round(elapsed_ms, 1))

    output = {
        "status": "complete",
        "samples": len(latencies),
        "latencies_ms": latencies,
        "p50_ms": pct(latencies, 0.50),
        "p95_ms": pct(latencies, 0.95),
        "mean_ms": round(statistics.mean(latencies), 1) if latencies else None,
        "statuses": statuses,
    }
    print(json.dumps(output))

    try:
        DB_PATH.unlink()
    except OSError:
        pass


if __name__ == "__main__":
    main()
