"""End-to-end backend tests for German Vocab Learner."""
import os
import time
import uuid
import pytest
import requests

BASE_URL = os.environ.get("REACT_APP_BACKEND_URL", "https://german-master-20.preview.emergentagent.com").rstrip("/")
API = f"{BASE_URL}/api"


# --- Fixtures ---
@pytest.fixture(scope="session")
def admin_session():
    s = requests.Session()
    r = s.post(f"{API}/auth/login", json={"email": "admin@vocab.app", "password": "admin123"})
    assert r.status_code == 200, r.text
    return s


@pytest.fixture(scope="session")
def user_session():
    s = requests.Session()
    email = f"testuser_{int(time.time())}_{uuid.uuid4().hex[:6]}@test.com"
    r = s.post(f"{API}/auth/register", json={"email": email, "password": "Test@1234", "name": "Tester"})
    assert r.status_code == 200, r.text
    s.email = email
    return s


# --- Auth ---
class TestAuth:
    def test_register_login_me(self):
        s = requests.Session()
        email = f"reg_{uuid.uuid4().hex[:8]}@test.com"
        r = s.post(f"{API}/auth/register", json={"email": email, "password": "Test@1234"})
        assert r.status_code == 200
        body = r.json()
        assert body["email"] == email and body["id"]
        # cookies set
        assert "access_token" in s.cookies and "refresh_token" in s.cookies
        # /me
        me = s.get(f"{API}/auth/me")
        assert me.status_code == 200
        assert me.json()["email"] == email

    def test_login_invalid(self):
        r = requests.post(f"{API}/auth/login", json={"email": "admin@vocab.app", "password": "wrong"})
        assert r.status_code == 401

    def test_logout_clears_cookies(self):
        s = requests.Session()
        email = f"lo_{uuid.uuid4().hex[:8]}@test.com"
        s.post(f"{API}/auth/register", json={"email": email, "password": "Test@1234"})
        r = s.post(f"{API}/auth/logout")
        assert r.status_code == 200
        # after logout cookies should be gone; /me must 401
        s2 = requests.Session()
        me = s2.get(f"{API}/auth/me")
        assert me.status_code == 401

    def test_me_requires_auth(self):
        r = requests.get(f"{API}/auth/me")
        assert r.status_code == 401

    def test_refresh_token(self):
        s = requests.Session()
        email = f"rf_{uuid.uuid4().hex[:8]}@test.com"
        s.post(f"{API}/auth/register", json={"email": email, "password": "Test@1234"})
        r = s.post(f"{API}/auth/refresh")
        assert r.status_code == 200


# --- Sessions ---
class TestSessions:
    def test_create_list_get_session(self, user_session):
        r = user_session.post(f"{API}/sessions", json={"name": "TEST_FurnitureRO"})
        assert r.status_code == 200
        sid = r.json()["id"]
        assert r.json()["name"] == "TEST_FurnitureRO"

        rl = user_session.get(f"{API}/sessions")
        assert rl.status_code == 200
        assert any(s["id"] == sid for s in rl.json())

        rg = user_session.get(f"{API}/sessions/{sid}")
        assert rg.status_code == 200
        assert rg.json()["word_count"] == 0


# --- Translation ---
class TestTranslate:
    def test_translate_der_tisch(self, user_session):
        r = user_session.post(f"{API}/translate", json={"text": "der Tisch"})
        assert r.status_code == 200, r.text
        tr = r.json()["translation"]
        # Allow some variability but expect "masa"-like
        assert tr and isinstance(tr, str)
        assert "mas" in tr.lower() or "tabel" in tr.lower()

    def test_translate_requires_auth(self):
        r = requests.post(f"{API}/translate", json={"text": "der Tisch"})
        assert r.status_code == 401


# --- Words ---
class TestWords:
    def test_create_word_autotranslate(self, user_session):
        sid = user_session.post(f"{API}/sessions", json={"name": "TEST_WordSess"}).json()["id"]
        r = user_session.post(f"{API}/words", json={"session_id": sid, "german_word": "der Tisch"})
        assert r.status_code == 200, r.text
        w = r.json()
        assert w["article"] == "der"
        assert w["base_word"].lower() == "tisch"
        assert w["romanian_translation"]
        # GET to verify persistence
        lst = user_session.get(f"{API}/sessions/{sid}/words").json()
        assert any(x["id"] == w["id"] for x in lst)
        sess = user_session.get(f"{API}/sessions/{sid}").json()
        assert sess["word_count"] >= 1


# --- Scoring (direct module testing) ---
class TestScoringModule:
    def test_evaluate_perfect(self):
        from scoring import evaluate_answer
        r = evaluate_answer("der Tisch", "der Tisch")
        assert r["score"] == 100

    def test_evaluate_wrong_article(self):
        from scoring import evaluate_answer
        r = evaluate_answer("die Tisch", "der Tisch")
        assert 70 <= r["score"] <= 80
        assert r["article_correct"] is False
        assert r["base_correct"] is True

    def test_evaluate_minor_typo_correct_article(self):
        from scoring import evaluate_answer
        r = evaluate_answer("der Tish", "der Tisch")  # distance 1
        assert 85 <= r["score"] <= 95
        assert r["article_correct"] is True

    def test_evaluate_very_wrong(self):
        from scoring import evaluate_answer
        r = evaluate_answer("xyz", "der Tisch")
        assert 0 <= r["score"] <= 50

    def test_sr_low_score_resets(self):
        from scoring import update_spaced_repetition
        word = {"ease_factor": 2.5, "interval": 6, "repetitions": 3}
        out = update_spaced_repetition(word, 40)
        assert out["repetitions"] == 0
        assert out["interval"] == 1

    def test_sr_high_score_increments(self):
        from scoring import update_spaced_repetition
        word = {"ease_factor": 2.5, "interval": 1, "repetitions": 1}
        out = update_spaced_repetition(word, 100)
        assert out["repetitions"] == 2
        assert out["interval"] == 3


# --- Tests flow (start, submit, finish, get) ---
class TestTestFlow:
    def _seed_session(self, sess):
        sid = sess.post(f"{API}/sessions", json={"name": f"TEST_Flow_{uuid.uuid4().hex[:6]}"}).json()["id"]
        for de, ro in [("der Tisch", "masa"), ("die Schule", "scoala"), ("das Buch", "carte"), ("der Mann", "barbat")]:
            r = sess.post(f"{API}/words", json={
                "session_id": sid, "german_word": de, "romanian_translation": ro,
            })
            assert r.status_code == 200
        return sid

    def test_start_test_returns_words(self, user_session):
        sid = self._seed_session(user_session)
        r = user_session.post(f"{API}/tests/start", json={"session_id": sid})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["test_id"]
        assert 1 <= len(body["words"]) <= 20
        assert body["total_unique"] == len(body["words"])

    def test_submit_perfect_answer_score_100(self, user_session):
        sid = self._seed_session(user_session)
        start = user_session.post(f"{API}/tests/start", json={"session_id": sid}).json()
        word = start["words"][0]
        r = user_session.post(f"{API}/tests/submit", json={
            "test_id": start["test_id"], "word_id": word["id"],
            "user_input": word["german_word"], "skipped": False,
        })
        assert r.status_code == 200
        body = r.json()
        assert body["score"] == 100
        assert body["is_correct"] is True

    def test_submit_skipped(self, user_session):
        sid = self._seed_session(user_session)
        start = user_session.post(f"{API}/tests/start", json={"session_id": sid}).json()
        word = start["words"][0]
        r = user_session.post(f"{API}/tests/submit", json={
            "test_id": start["test_id"], "word_id": word["id"],
            "user_input": "", "skipped": True,
        })
        assert r.status_code == 200
        assert r.json()["score"] == 0
        assert r.json()["is_correct"] is False

    def test_submit_wrong_article(self, user_session):
        sid = self._seed_session(user_session)
        start = user_session.post(f"{API}/tests/start", json={"session_id": sid}).json()
        word = next(w for w in start["words"] if w["article"])
        wrong_art = "das" if word["article"] != "das" else "die"
        r = user_session.post(f"{API}/tests/submit", json={
            "test_id": start["test_id"], "word_id": word["id"],
            "user_input": f"{wrong_art} {word['base_word']}", "skipped": False,
        })
        assert r.status_code == 200
        assert 70 <= r.json()["score"] <= 80

    def test_finish_and_get(self, user_session):
        sid = self._seed_session(user_session)
        start = user_session.post(f"{API}/tests/start", json={"session_id": sid}).json()
        tid = start["test_id"]
        # Answer 2 correctly
        for w in start["words"][:2]:
            user_session.post(f"{API}/tests/submit", json={
                "test_id": tid, "word_id": w["id"],
                "user_input": w["german_word"], "skipped": False,
            })
        fin = user_session.post(f"{API}/tests/{tid}/finish")
        assert fin.status_code == 200
        assert fin.json()["avg_score"] == 100.0
        g = user_session.get(f"{API}/tests/{tid}")
        assert g.status_code == 200
        assert g.json()["completed"] is True
        assert g.json()["total_answers"] == 2


# --- Stats & history ---
class TestStats:
    def test_stats_overview(self, user_session):
        r = user_session.get(f"{API}/stats/overview")
        assert r.status_code == 200
        body = r.json()
        for k in ["total_words", "mastered", "accuracy", "streak_days", "score_history", "hardest_words"]:
            assert k in body

    def test_history(self, user_session):
        r = user_session.get(f"{API}/history?limit=10")
        assert r.status_code == 200
        assert isinstance(r.json(), list)


# --- Unauthorized access ---
class TestUnauthorized:
    def test_sessions_requires_auth(self):
        assert requests.get(f"{API}/sessions").status_code == 401
        assert requests.post(f"{API}/words", json={}).status_code == 401
        assert requests.get(f"{API}/stats/overview").status_code == 401


# --- TTS (new feature) ---
class TestTTS:
    def test_tts_requires_auth(self):
        r = requests.post(f"{API}/tts", json={"text": "der Tisch"})
        assert r.status_code == 401

    def test_tts_returns_audio(self, user_session):
        r = user_session.post(f"{API}/tts", json={"text": "der Tisch"})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["mime"] == "audio/mpeg"
        assert body["audio_base64"]
        import base64
        raw = base64.b64decode(body["audio_base64"])
        assert len(raw) > 5000  # > 5KB

    def test_tts_cache_is_faster_on_second_call(self, user_session):
        text = f"die Schule {uuid.uuid4().hex[:4]}"
        t0 = time.time()
        r1 = user_session.post(f"{API}/tts", json={"text": text})
        d1 = time.time() - t0
        assert r1.status_code == 200
        t0 = time.time()
        r2 = user_session.post(f"{API}/tts", json={"text": text})
        d2 = time.time() - t0
        assert r2.status_code == 200
        assert r1.json()["audio_base64"] == r2.json()["audio_base64"]
        # Second call should be much faster (cached, no network)
        assert d2 < max(0.5, d1 * 0.5)

    def test_tts_empty_text_400(self, user_session):
        r = user_session.post(f"{API}/tts", json={"text": "   "})
        assert r.status_code == 400


# --- Per-session stats (new feature) ---
class TestSessionStatsDetail:
    def test_session_stats_shape_and_sort(self, user_session):
        # Seed a session with words + history
        sid = user_session.post(f"{API}/sessions", json={"name": f"TEST_Stats_{uuid.uuid4().hex[:6]}"}).json()["id"]
        for de, ro in [("der Tisch", "masa"), ("die Schule", "scoala"), ("das Buch", "carte")]:
            user_session.post(f"{API}/words", json={
                "session_id": sid, "german_word": de, "romanian_translation": ro,
            })
        start = user_session.post(f"{API}/tests/start", json={"session_id": sid}).json()
        tid = start["test_id"]
        # Submit one perfect and one wrong
        w_good = start["words"][0]
        w_bad = start["words"][1]
        user_session.post(f"{API}/tests/submit", json={
            "test_id": tid, "word_id": w_good["id"],
            "user_input": w_good["german_word"], "skipped": False,
        })
        user_session.post(f"{API}/tests/submit", json={
            "test_id": tid, "word_id": w_bad["id"],
            "user_input": "xyz", "skipped": False,
        })
        user_session.post(f"{API}/tests/{tid}/finish")

        r = user_session.get(f"{API}/sessions/{sid}/stats")
        assert r.status_code == 200, r.text
        body = r.json()
        # Shape
        assert set(body.keys()) >= {"session", "totals", "score_history", "per_word"}
        assert body["session"]["id"] == sid
        assert body["session"]["name"]
        assert body["session"]["created_at"]
        for k in ["words", "mastered", "accuracy", "tests_taken", "avg_score", "total_attempts"]:
            assert k in body["totals"]
        assert body["totals"]["words"] == 3
        assert body["totals"]["total_attempts"] == 2
        assert body["totals"]["tests_taken"] == 1
        assert isinstance(body["score_history"], list)
        assert len(body["score_history"]) == 2
        for h in body["score_history"]:
            assert "timestamp" in h and "score" in h
        # per_word
        assert isinstance(body["per_word"], list)
        assert len(body["per_word"]) == 3
        for w in body["per_word"]:
            for k in ["id", "german_word", "base_word", "article", "romanian_translation",
                     "attempts", "avg_score", "last_score", "repetitions"]:
                assert k in w
        # Sorted by lowest avg_score first (the attempted-and-wrong word should come before perfect)
        attempted = [w for w in body["per_word"] if w["attempts"] > 0]
        assert len(attempted) >= 2
        assert attempted[0]["avg_score"] <= attempted[1]["avg_score"]

    def test_session_stats_not_found(self, user_session):
        r = user_session.get(f"{API}/sessions/507f1f77bcf86cd799439011/stats")
        assert r.status_code == 404

    def test_session_stats_requires_auth(self):
        r = requests.get(f"{API}/sessions/507f1f77bcf86cd799439011/stats")
        assert r.status_code == 401

