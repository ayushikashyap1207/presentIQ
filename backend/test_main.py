import os
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from database.connection import Base, get_db
import main
from main import app

# Isolated file-based SQLite database for integration tests
SQLALCHEMY_DATABASE_URL = "sqlite:///./test.db"
engine = create_engine(SQLALCHEMY_DATABASE_URL, connect_args={"check_same_thread": False})
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def override_get_db():
    try:
        db = TestingSessionLocal()
        yield db
    finally:
        db.close()


app.dependency_overrides[get_db] = override_get_db


@pytest.fixture(scope="module", autouse=True)
def setup_db():
    if os.path.exists("./test.db"):
        os.remove("./test.db")
    Base.metadata.create_all(bind=engine)
    yield
    Base.metadata.drop_all(bind=engine)
    if os.path.exists("./test.db"):
        os.remove("./test.db")


@pytest.fixture(autouse=True)
def mock_heavy_services(monkeypatch):
    mock_result = {
        "text": "Hello um this is a test presentation basically with some filler words",
        "language": "en",
        "duration": 30.0,
        "words": [
            {"word": "Hello", "start": 0.2, "end": 0.5},
            {"word": "um", "start": 0.6, "end": 0.9},
            {"word": "this", "start": 1.0, "end": 1.2},
            {"word": "is", "start": 1.3, "end": 1.5},
            {"word": "a", "start": 1.6, "end": 1.7},
            {"word": "test", "start": 1.8, "end": 2.1},
            {"word": "presentation", "start": 2.2, "end": 2.9},
            {"word": "basically", "start": 3.0, "end": 3.5},
            {"word": "with", "start": 4.6, "end": 4.9},
            {"word": "some", "start": 5.0, "end": 5.2},
            {"word": "filler", "start": 5.3, "end": 5.6},
            {"word": "words", "start": 5.7, "end": 6.0},
        ],
    }

    class FakeTranscriptionService:
        def transcribe(self, audio_file_path):
            return mock_result

        def _mock_transcribe(self):
            return mock_result

    monkeypatch.setattr(main, "TranscriptionService", FakeTranscriptionService)
    monkeypatch.setattr(
        main.SignalProcessingService,
        "analyze_audio",
        staticmethod(lambda path: {
            "pitch_variance": 64.0,
            "pitch_label": "Medium (Conversational)",
            "volume_consistency": 82.0,
            "raw_pitch_variance": 1000.0,
        }),
    )


client = TestClient(app)


def register_and_login(email: str, name: str, password: str = "password123") -> dict:
    reg = client.post("/auth/register", json={"email": email, "full_name": name, "password": password})
    assert reg.status_code == 201, reg.text
    login = client.post("/auth/login", data={"username": email, "password": password})
    assert login.status_code == 200, login.text
    token = login.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def run_pipeline(headers: dict, title: str, mode: str, visual: dict, duration: int = 60) -> str:
    create = client.post(
        "/session",
        json={"title": title, "duration_seconds": duration, "mode": mode},
        headers=headers,
    )
    assert create.status_code == 200, create.text
    session_id = create.json()["id"]

    upload = client.post(
        f"/session/{session_id}/upload-audio",
        files={"file": ("recording.wav", b"RIFF....WAVEfmt ....", "audio/wav")},
        headers=headers,
    )
    assert upload.status_code == 200, upload.text
    assert upload.json()["status"] == "uploaded"

    transcribe = client.post(f"/session/{session_id}/transcribe", headers=headers)
    assert transcribe.status_code == 200, transcribe.text

    analyze = client.post(
        f"/session/{session_id}/analyze-metrics",
        json=visual,
        headers=headers,
    )
    assert analyze.status_code == 200, analyze.text

    feedback = client.post(f"/session/{session_id}/generate-feedback", headers=headers)
    assert feedback.status_code == 200, feedback.text
    return session_id


def test_health_is_public():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_auth_is_required_for_every_data_endpoint():
    assert client.get("/session").status_code == 401
    assert client.get("/analytics").status_code == 401
    assert client.get("/auth/me").status_code == 401
    assert client.get("/auth/me", headers={"Authorization": "Bearer invalid.token.value"}).status_code == 401


def test_auth_flow_and_me():
    headers = register_and_login("test@presentiq.com", "Test User")

    me = client.get("/auth/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["email"] == "test@presentiq.com"
    assert me.json()["full_name"] == "Test User"

    update = client.patch("/auth/me", json={"full_name": "Updated Name"}, headers=headers)
    assert update.status_code == 200
    assert update.json()["full_name"] == "Updated Name"

    duplicate = client.post(
        "/auth/register",
        json={"email": "test@presentiq.com", "full_name": "Dup", "password": "password123"},
    )
    assert duplicate.status_code == 400

    weak = client.post(
        "/auth/register",
        json={"email": "weak@presentiq.com", "full_name": "Weak", "password": "short"},
    )
    assert weak.status_code == 422


def test_session_lifecycle_gap_analysis_and_progress():
    headers = register_and_login("alex@presentiq.com", "Alex")

    baseline_id = run_pipeline(
        headers,
        "Practice Pitch 1",
        "presentation",
        {"eyeContact": 60, "postureScore": 70, "headStability": 72, "fidgetScore": 30},
        duration=60,
    )

    detail = client.get(f"/session/{baseline_id}", headers=headers)
    assert detail.status_code == 200
    data = detail.json()
    assert data["mode"] == "presentation"
    assert data["feedback"]["summary"] is not None
    assert "analysis" in data and data["analysis"]["overall_score"] > 0
    gap_keys = {g["metric"] for g in data["analysis"]["gaps"]}
    assert {"eye_contact_percentage", "posture_score", "average_wpm", "filler_words_count"} <= gap_keys
    assert len(data["analysis"]["priority_fixes"]) >= 1
    assert data["comparison"] is None

    # Second, improved session
    improved_id = run_pipeline(
        headers,
        "Practice Pitch 2",
        "interview",
        {"eyeContact": 85, "postureScore": 90, "headStability": 90, "fidgetScore": 8},
        duration=90,
    )

    detail2 = client.get(f"/session/{improved_id}", headers=headers)
    assert detail2.status_code == 200
    data2 = detail2.json()
    assert data2["comparison"] is not None
    assert data2["comparison"]["overall_direction"] == "improved"
    assert data2["comparison"]["overall_delta"] > 0

    analytics = client.get("/analytics", headers=headers)
    assert analytics.status_code == 200
    analytics_data = analytics.json()
    assert "trends" in analytics_data
    progress = analytics_data["progress"]
    assert progress["sessions_analyzed"] == 2
    assert progress["overall"]["latest"] > progress["overall"]["first"]
    assert progress["overall"]["direction"] == "improving"
    assert progress["has_enough_data"] is True
    assert len(progress["score_history"]) == 2

    # Session listing returns real score + mode
    listing = client.get("/session", headers=headers)
    assert listing.status_code == 200
    assert len(listing.json()) == 2
    assert all("analysis" in item for item in listing.json())

    # Delete session
    delete = client.delete(f"/session/{baseline_id}", headers=headers)
    assert delete.status_code == 204
    assert client.get(f"/session/{baseline_id}", headers=headers).status_code == 404


def test_unmeasured_visual_signals_are_marked_not_measured():
    headers = register_and_login("audio@presentiq.com", "Audio Only")
    sid = run_pipeline(headers, "Audio only", "elevator", {}, duration=60)
    detail = client.get(f"/session/{sid}", headers=headers).json()
    gaps = {g["metric"]: g for g in detail["analysis"]["gaps"]}
    assert gaps["eye_contact_percentage"]["status"] == "not_measured"
    assert gaps["eye_contact_percentage"]["score"] is None
    # Audio metrics still scored
    assert gaps["average_wpm"]["status"] != "not_measured"


def test_users_cannot_access_each_others_data():
    alice = register_and_login("alice@presentiq.com", "Alice")
    bob = register_and_login("bob@presentiq.com", "Bob")

    alice_session = run_pipeline(
        alice, "Alice private session", "presentation",
        {"eyeContact": 80, "postureScore": 85, "headStability": 85, "fidgetScore": 10},
    )

    # Bob cannot see, read, analyse or delete Alice's session
    assert client.get("/session", headers=bob).json() == []
    assert client.get(f"/session/{alice_session}", headers=bob).status_code == 404
    assert client.get(f"/session/{alice_session}/analysis", headers=bob).status_code == 404
    assert client.delete(f"/session/{alice_session}", headers=bob).status_code == 404
    assert client.post(f"/session/{alice_session}/transcribe", headers=bob).status_code == 404
    assert client.post(f"/session/{alice_session}/generate-feedback", headers=bob).status_code == 404
    bob_analytics = client.get("/analytics", headers=bob).json()
    assert bob_analytics["progress"]["sessions_analyzed"] == 0

    # Alice still has her session
    assert client.get(f"/session/{alice_session}", headers=alice).status_code == 200

    # Export returns only the account's own data
    export = client.get("/auth/export", headers=alice).json()
    assert export["user"]["email"] == "alice@presentiq.com"
    assert all(s["id"] == alice_session for s in export["sessions"])


def test_account_deletion_requires_password_and_removes_data():
    carol = register_and_login("carol@presentiq.com", "Carol")
    sid = run_pipeline(
        carol, "Carol session", "interview",
        {"eyeContact": 75, "postureScore": 80, "headStability": 80, "fidgetScore": 12},
    )

    wrong = client.request("DELETE", "/auth/me", json={"password": "wrong-password"}, headers=carol)
    assert wrong.status_code == 400

    deleted = client.request("DELETE", "/auth/me", json={"password": "password123"}, headers=carol)
    assert deleted.status_code == 204
    # Token is no longer valid because the user is gone
    assert client.get("/auth/me", headers=carol).status_code == 401
    assert client.get(f"/session/{sid}", headers=carol).status_code == 401


def test_roleplay_personas_and_turn_loop():
    headers = register_and_login("roleplay@presentiq.com", "Roleplay User")
    personas = client.get("/personas", headers=headers)
    assert personas.status_code == 200
    assert len(personas.json()) >= 3
    assert {p["id"] for p in personas.json()} >= {"tough_interviewer", "skeptical_client", "feedback_conversation"}

    created = client.post(
        "/session",
        json={"title": "Tough interviewer roleplay", "mode": "roleplay", "persona_id": "tough_interviewer"},
        headers=headers,
    )
    assert created.status_code == 200, created.text
    session = created.json()
    assert session["roleplay"] is True
    assert session["persona_name"] == "Maya Chen"
    sid = session["id"]

    turns = client.get(f"/session/{sid}/turns", headers=headers)
    assert turns.status_code == 200
    assert len(turns.json()) == 1
    assert turns.json()[0]["role"] == "persona"

    answers = [
        "In my last role I led a payments migration. First I mapped all dependent services, then I moved 12 million records in batches. As a result we reduced downtime to 4 minutes and saved about 30 hours per month.",
        "The hardest trade-off was limiting the first release to the three highest-volume services. I chose that because it reduced risk while still covering 78 percent of traffic.",
        "Two platform engineers disagreed with the sequencing. I ran a 30 minute review, showed the rollback plan and gave them ownership of the verification step. We shipped on time.",
        "If I ran it again I would start the data reconciliation two weeks earlier and add an automated check for orphaned rows.",
    ]

    for index, answer in enumerate(answers):
        response = client.post(
            f"/session/{sid}/turn",
            data={
                "text": answer,
                "start_seconds": str(index * 20),
                "visual_metrics": '{"eyeContact": 80, "postureScore": 85, "headStability": 88, "fidgetScore": 8}',
            },
            headers=headers,
        )
        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["answer_turn"]["transcript"] == answer
        assert len(payload["content_scores"]) == 4
        for score in payload["content_scores"]:
            assert 1 <= score["score"] <= 5
            assert score["evidence_quote"] == "" or score["evidence_quote"].lower() in answer.lower()
        if index < 3:
            assert payload["is_complete"] is False
            assert "?" in payload["next_turn"]["text"]
        else:
            assert payload["is_complete"] is True
            assert payload["session_status"] == "feedback_ready"

    detail = client.get(f"/session/{sid}", headers=headers)
    assert detail.status_code == 200
    report = detail.json()
    assert report["persona_name"] == "Maya Chen"
    assert report["turns"][-1]["role"] == "persona"
    assert len(report["content_scores"]) == 16
    assert report["content_summary"]["overall_average"] > 0
    assert set(report["content_summary"]["dimensions"].keys()) == {
        "structure", "specificity", "communication", "evidence",
    }
    assert report["feedback"] is not None
    assert report["analysis"]["measured_metrics"] >= 5

    analytics = client.get("/analytics", headers=headers).json()
    assert analytics["progress"]["sessions_analyzed"] == 1

    chat = client.post(
        f"/session/{sid}/chat",
        json={"message": "Why was my pace bad at 0:25?"},
        headers=headers,
    )
    assert chat.status_code == 200, chat.text
    chat_data = chat.json()
    assert chat_data["answer"]
    assert len(chat_data["citations"]) >= 1
    assert chat_data["citations"][0]["turn_index"] >= 1
    assert chat_data["citations"][0]["quote"]

    history = client.get(f"/session/{sid}/chat", headers=headers)
    assert history.status_code == 200
    assert [m["role"] for m in history.json()] == ["user", "coach"]


def test_roleplay_cross_user_isolation_and_early_completion():
    alice = register_and_login("rp_alice@presentiq.com", "RP Alice")
    bob = register_and_login("rp_bob@presentiq.com", "RP Bob")
    created = client.post(
        "/session",
        json={"title": "Feedback conversation", "mode": "roleplay", "persona_id": "feedback_conversation"},
        headers=alice,
    ).json()
    sid = created["id"]

    # Bob cannot see or interact with Alice's roleplay session.
    assert client.get(f"/session/{sid}/turns", headers=bob).status_code == 404
    assert client.post(f"/session/{sid}/turn", data={"text": "Hello"}, headers=bob).status_code == 404
    assert client.post(f"/session/{sid}/complete", headers=bob).status_code == 404
    assert client.post(f"/session/{sid}/chat", json={"message": "Summarise"}, headers=bob).status_code == 404

    # Ending before any answer fails.
    assert client.post(f"/session/{sid}/complete", headers=alice).status_code == 400

    answer = "Sam, I want to be direct: the last two deadlines slipped by four days and the release moved twice. I appreciate you flagging the dependency early. Let's agree weekly checkpoints on Mondays and I will escalate blockers within one day."
    turn = client.post(
        f"/session/{sid}/turn",
        data={"text": answer, "start_seconds": "0"},
        headers=alice,
    )
    assert turn.status_code == 200, turn.text
    assert turn.json()["is_complete"] is False

    complete = client.post(f"/session/{sid}/complete", headers=alice)
    assert complete.status_code == 200, complete.text
    completed = complete.json()
    assert completed["status"] == "feedback_ready"
    assert completed["user_turns"] == 1
    assert completed["content_summary"]["dimensions"]["empathy"]["average"] >= 1

    detail = client.get(f"/session/{sid}", headers=alice).json()
    assert detail["status"] == "feedback_ready"
    assert detail["turns"][-1]["role"] == "persona"

    # Non-roleplay sessions reject turn endpoints.
    normal = run_pipeline(
        alice, "Normal session", "presentation",
        {"eyeContact": 80, "postureScore": 85, "headStability": 85, "fidgetScore": 10},
    )
    assert client.get(f"/session/{normal}/turns", headers=alice).status_code == 400
    assert client.post(f"/session/{normal}/turn", data={"text": "Foo"}, headers=alice).status_code == 400
