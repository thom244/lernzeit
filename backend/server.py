from dotenv import load_dotenv
from pathlib import Path

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")

import os
import logging
import random
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import FastAPI, APIRouter, HTTPException, Depends, Response, Request
from starlette.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr, Field

from auth_utils import (
    hash_password, verify_password,
    create_access_token, create_refresh_token,
    set_auth_cookies, clear_auth_cookies,
    get_current_user, decode_token,
)
from scoring import evaluate_answer, parse_german, update_spaced_repetition
from translator import translate_de_to_ro
from tts import synthesize_german
import supabase_db as db


app = FastAPI(title="German Vocab Learner API")

frontend_url = os.environ.get("FRONTEND_URL", "http://localhost:3000")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[frontend_url, "http://localhost:3000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

api = APIRouter(prefix="/api")
logger = logging.getLogger("vocab")
logging.basicConfig(level=logging.INFO)


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)
    name: Optional[str] = None


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: str
    email: str
    name: Optional[str] = None
    role: str = "user"


class SessionCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)


class SessionOut(BaseModel):
    id: str
    name: str
    word_count: int = 0
    mastered_count: int = 0
    avg_score: float = 0.0
    created_at: str


class WordCreate(BaseModel):
    session_id: str
    german_word: str = Field(min_length=1)
    romanian_translation: Optional[str] = None


class WordOut(BaseModel):
    id: str
    session_id: str
    german_word: str
    base_word: str
    article: str
    romanian_translation: str
    ease_factor: float
    interval: int
    repetitions: int
    last_score: int
    next_review_date: str


class TranslateIn(BaseModel):
    text: str


class TTSIn(BaseModel):
    text: str
    voice: Optional[str] = "alloy"


class TestStartIn(BaseModel):
    session_id: str


class TestSubmitIn(BaseModel):
    test_id: str
    word_id: str
    user_input: str
    skipped: bool = False


def _user_dep():
    async def dep(request: Request):
        return await get_current_user(request)
    return dep


DynUser = Depends(_user_dep())


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _serialize_word(w: dict, set_id: str) -> dict:
    return {
        "id": str(w["id"]),
        "session_id": set_id,
        "german_word": w["german_word"],
        "base_word": w.get("base_word", ""),
        "article": w.get("article", ""),
        "romanian_translation": w.get("romanian_translation", ""),
        "ease_factor": float(w.get("ease_factor", 2.5)),
        "interval": int(w.get("interval_days", 1)),
        "repetitions": int(w.get("repetitions", 0)),
        "last_score": int(w.get("last_score", 0)),
        "next_review_date": w.get("next_review_date", now_iso()),
    }


def _word_to_dict(w: dict) -> dict:
    w["id"] = str(w["id"])
    return w


@app.on_event("startup")
async def on_startup():
    admin_email = os.environ.get("ADMIN_EMAIL", "admin@vocab.app")
    admin_password = os.environ.get("ADMIN_PASSWORD", "admin123")
    existing = await db.select_one("profiles", {"email": f"eq.{admin_email}"})
    if existing is None:
        await db.insert("profiles", {
            "email": admin_email,
            "password_hash": hash_password(admin_password),
            "name": "Admin",
            "auth_provider": "email",
        })
        logger.info("Seeded admin user")
    elif not verify_password(admin_password, existing["password_hash"]):
        await db.update("profiles", {"password_hash": hash_password(admin_password)}, {"email": f"eq.{admin_email}"})


@app.on_event("shutdown")
async def on_shutdown():
    pass


@api.post("/auth/register", response_model=UserOut)
async def register(body: RegisterIn, response: Response):
    email = body.email.lower().strip()
    existing = await db.select_one("profiles", {"email": f"eq.{email}"})
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    doc = {
        "email": email,
        "password_hash": hash_password(body.password),
        "name": body.name or email.split("@")[0],
        "auth_provider": "email",
    }
    row = await db.insert("profiles", doc)
    uid = str(row["id"])
    set_auth_cookies(response, create_access_token(uid, email), create_refresh_token(uid))
    return UserOut(id=uid, email=email, name=row["name"], role="user")


@api.post("/auth/login", response_model=UserOut)
async def login(body: LoginIn, response: Response):
    email = body.email.lower().strip()
    user = await db.select_one("profiles", {"email": f"eq.{email}"})
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    uid = str(user["id"])
    set_auth_cookies(response, create_access_token(uid, email), create_refresh_token(uid))
    return UserOut(id=uid, email=email, name=user.get("name"), role="user")


@api.post("/auth/logout")
async def logout(response: Response):
    clear_auth_cookies(response)
    return {"ok": True}


@api.get("/auth/me", response_model=UserOut)
async def me(user=DynUser):
    return UserOut(id=user["id"], email=user["email"], name=user.get("name"), role="user")


@api.post("/auth/refresh")
async def refresh(request: Request, response: Response):
    token = request.cookies.get("refresh_token")
    if not token:
        raise HTTPException(status_code=401, detail="No refresh token")
    try:
        payload = decode_token(token, "refresh")
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid refresh token")
    uid = payload["sub"]
    user = await db.select_one("profiles", {"id": f"eq.{uid}"})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    set_auth_cookies(response, create_access_token(uid, user["email"]), create_refresh_token(uid))
    return {"ok": True}


@api.post("/translate")
async def translate(body: TranslateIn, user=DynUser):
    if not body.text.strip():
        return {"translation": ""}
    try:
        translation = await translate_de_to_ro(body.text.strip())
        return {"translation": translation}
    except Exception as e:
        logger.exception("DeepL translation failed")
        raise HTTPException(status_code=502, detail=f"Translation failed: {e}")


@api.post("/tts")
async def tts(body: TTSIn, user=DynUser):
    text = (body.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Text required")
    if len(text) > 200:
        raise HTTPException(status_code=400, detail="Text too long")
    try:
        audio = await synthesize_german(text, voice=body.voice or "alloy")
    except Exception as e:
        logger.exception("TTS failed")
        raise HTTPException(status_code=502, detail=f"TTS failed: {e}")
    import base64
    return {"audio_base64": base64.b64encode(audio).decode("ascii"), "mime": "audio/mpeg"}


async def _set_stats(user_id: str, set_id: str) -> dict:
    words = await db.select("vocabulary_words", {"user_id": f"eq.{user_id}", "set_id": f"eq.{set_id}"})
    if not words:
        return {"word_count": 0, "mastered_count": 0, "avg_score": 0.0}
    mastered = sum(1 for w in words if w.get("repetitions", 0) >= 3 and w.get("last_score", 0) >= 80)
    scores = [w.get("last_score", 0) for w in words if w.get("last_score", 0) > 0]
    avg = round(sum(scores) / len(scores), 1) if scores else 0.0
    return {"word_count": len(words), "mastered_count": mastered, "avg_score": avg}


@api.post("/sessions", response_model=SessionOut)
async def create_session(body: SessionCreate, user=DynUser):
    doc = {
        "user_id": user["id"],
        "name": body.name.strip(),
        "description": "",
    }
    row = await db.insert("word_sets", doc)
    created = row.get("created_at", now_iso())
    if isinstance(created, datetime):
        created = created.isoformat()
    return SessionOut(id=str(row["id"]), name=row["name"], created_at=str(created))


@api.get("/sessions", response_model=List[SessionOut])
async def list_sessions(user=DynUser):
    rows = await db.select("word_sets", {"user_id": f"eq.{user['id']}"}, order="created_at.desc")
    out = []
    for s in rows:
        sid = str(s["id"])
        stats = await _set_stats(user["id"], sid)
        created = s.get("created_at", now_iso())
        if isinstance(created, datetime):
            created = created.isoformat()
        out.append(SessionOut(id=sid, name=s["name"], created_at=str(created), **stats))
    return out


@api.get("/sessions/{session_id}", response_model=SessionOut)
async def get_session(session_id: str, user=DynUser):
    s = await db.select_one("word_sets", {"id": f"eq.{session_id}", "user_id": f"eq.{user['id']}"})
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    stats = await _set_stats(user["id"], session_id)
    created = s.get("created_at", now_iso())
    if isinstance(created, datetime):
        created = created.isoformat()
    return SessionOut(id=session_id, name=s["name"], created_at=str(created), **stats)


@api.delete("/sessions/{session_id}")
async def delete_session(session_id: str, user=DynUser):
    s = await db.select_one("word_sets", {"id": f"eq.{session_id}", "user_id": f"eq.{user['id']}"})
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    await db.delete("vocabulary_words", {"set_id": f"eq.{session_id}", "user_id": f"eq.{user['id']}"})
    await db.delete("word_sets", {"id": f"eq.{session_id}", "user_id": f"eq.{user['id']}"})
    return {"ok": True}


@api.get("/sessions/{session_id}/stats")
async def session_stats_detail(session_id: str, user=DynUser):
    session = await db.select_one("word_sets", {"id": f"eq.{session_id}", "user_id": f"eq.{user['id']}"})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    words = await db.select("vocabulary_words", {"user_id": f"eq.{user['id']}", "set_id": f"eq.{session_id}"})
    word_ids = [str(w["id"]) for w in words]

    history = await db.select("test_answers",
        {"user_id": f"eq.{user['id']}", "word_id": f"in.({','.join(word_ids)})"},
        order="created_at.asc",
    )

    total_attempts = len(history)
    avg_score = round(sum(h["score"] for h in history) / total_attempts, 1) if total_attempts else 0.0
    correct = sum(1 for h in history if h["score"] >= 85)
    accuracy = round(100 * correct / total_attempts, 1) if total_attempts else 0.0
    mastered = sum(1 for w in words if w.get("repetitions", 0) >= 3 and w.get("last_score", 0) >= 80)

    sessions_count = await db.count("test_sessions",
        {"user_id": f"eq.{user['id']}", "set_id": f"eq.{session_id}", "ended_at": f"not.is.null"}
    )

    score_history = [{"timestamp": h["created_at"] if isinstance(h["created_at"], str) else h["created_at"].isoformat(), "score": h["score"]} for h in history]

    by_word = {}
    for h in history:
        wid = str(h["word_id"])
        s = by_word.setdefault(wid, {"attempts": 0, "total_score": 0, "scores": []})
        s["attempts"] += 1
        s["total_score"] += h["score"]
        s["scores"].append(h["score"])

    per_word = []
    for w in words:
        wid = str(w["id"])
        bw = by_word.get(wid, {"attempts": 0, "total_score": 0, "scores": []})
        per_word.append({
            "id": wid,
            "german_word": w["german_word"],
            "base_word": w.get("base_word", ""),
            "article": w.get("article", ""),
            "romanian_translation": w.get("romanian_translation", ""),
            "attempts": bw["attempts"],
            "avg_score": round(bw["total_score"] / bw["attempts"], 1) if bw["attempts"] else 0,
            "last_score": w.get("last_score", 0),
            "repetitions": w.get("repetitions", 0),
            "next_review_date": w.get("next_review_date"),
        })
    per_word.sort(key=lambda r: (r["avg_score"] if r["attempts"] else 999, -r["attempts"]))

    created = session.get("created_at", now_iso())
    if isinstance(created, datetime):
        created = created.isoformat()

    return {
        "session": {"id": session_id, "name": session["name"], "created_at": str(created)},
        "totals": {
            "words": len(words),
            "mastered": mastered,
            "total_attempts": total_attempts,
            "avg_score": avg_score,
            "accuracy": accuracy,
            "tests_taken": sessions_count,
        },
        "score_history": score_history,
        "per_word": per_word,
    }


@api.post("/words", response_model=WordOut)
async def create_word(body: WordCreate, user=DynUser):
    session = await db.select_one("word_sets", {"id": f"eq.{body.session_id}", "user_id": f"eq.{user['id']}"})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    german = body.german_word.strip()
    article, base = parse_german(german)
    romanian = (body.romanian_translation or "").strip()
    if not romanian:
        try:
            romanian = await translate_de_to_ro(german)
        except Exception as e:
            logger.warning(f"Translation failed during word create: {e}")
            romanian = ""

    doc = {
        "user_id": user["id"],
        "set_id": body.session_id,
        "german_word": german,
        "base_word": base,
        "article": article,
        "romanian_translation": romanian,
        "ease_factor": 2.5,
        "interval_days": 1,
        "repetitions": 0,
        "last_score": 0,
        "total_attempts": 0,
        "total_correct": 0,
        "next_review_date": now_iso(),
        "updated_at": now_iso(),
    }
    row = await db.insert("vocabulary_words", doc)
    return _serialize_word(row, body.session_id)


@api.get("/sessions/{session_id}/words", response_model=List[WordOut])
async def list_words(session_id: str, user=DynUser):
    rows = await db.select("vocabulary_words",
        {"user_id": f"eq.{user['id']}", "set_id": f"eq.{session_id}"},
        order="created_at.desc",
    )
    return [_serialize_word(w, session_id) for w in rows]


@api.delete("/words/{word_id}")
async def delete_word(word_id: str, user=DynUser):
    w = await db.select_one("vocabulary_words", {"id": f"eq.{word_id}", "user_id": f"eq.{user['id']}"})
    if not w:
        raise HTTPException(status_code=404, detail="Word not found")
    await db.delete("vocabulary_words", {"id": f"eq.{word_id}", "user_id": f"eq.{user['id']}"})
    return {"ok": True}


@api.post("/tests/start")
async def start_test(body: TestStartIn, user=DynUser):
    session = await db.select_one("word_sets", {"id": f"eq.{body.session_id}", "user_id": f"eq.{user['id']}"})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    now = now_iso()
    due = await db.select("vocabulary_words", {
        "user_id": f"eq.{user['id']}",
        "set_id": f"eq.{body.session_id}",
        "next_review_date": f"lte.{now}",
    })
    if not due:
        due = await db.select("vocabulary_words", {
            "user_id": f"eq.{user['id']}",
            "set_id": f"eq.{body.session_id}",
        })
    if not due:
        raise HTTPException(status_code=400, detail="No words in this session yet")

    random.shuffle(due)
    selected = due[:20]

    test_doc = {
        "user_id": user["id"],
        "set_id": body.session_id,
        "total_questions": 0,
        "unique_words": len(selected),
        "correct_answers": 0,
        "average_score": 0,
    }
    row = await db.insert("test_sessions", test_doc)

    return {
        "test_id": str(row["id"]),
        "session_name": session["name"],
        "total_unique": len(selected),
        "words": [
            {
                "id": str(w["id"]),
                "romanian_translation": w.get("romanian_translation", ""),
                "german_word": w["german_word"],
                "article": w.get("article", ""),
                "base_word": w.get("base_word", ""),
            }
            for w in selected
        ],
    }


@api.post("/tests/submit")
async def submit_answer(body: TestSubmitIn, user=DynUser):
    test = await db.select_one("test_sessions", {"id": f"eq.{body.test_id}", "user_id": f"eq.{user['id']}"})
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")
    word = await db.select_one("vocabulary_words", {"id": f"eq.{body.word_id}", "user_id": f"eq.{user['id']}"})
    if not word:
        raise HTTPException(status_code=404, detail="Word not found")

    correct = word["german_word"]
    if body.skipped:
        result = {
            "score": 0, "distance": -1,
            "user_article": "", "correct_article": word.get("article", ""),
            "user_base": "", "correct_base": word.get("base_word", ""),
            "article_correct": False, "base_correct": False, "skipped": True,
        }
    else:
        result = evaluate_answer(body.user_input, correct)
        result["skipped"] = False

    sr = update_spaced_repetition(word, result["score"])
    sr["total_attempts"] = word.get("total_attempts", 0) + 1
    if result["score"] >= 85:
        sr["total_correct"] = word.get("total_correct", 0) + 1
    sr["updated_at"] = now_iso()
    await db.update("vocabulary_words", sr, {"id": f"eq.{word['id']}"})

    answer_doc = {
        "session_id": body.test_id,
        "word_id": body.word_id,
        "user_id": user["id"],
        "romanian_prompt": word.get("romanian_translation", ""),
        "correct_german": correct,
        "user_input": "" if body.skipped else body.user_input,
        "score": result["score"],
        "is_correct": result["score"] >= 85,
    }
    await db.insert("test_answers", answer_doc)

    return {
        "score": result["score"],
        "correct_answer": correct,
        "article_correct": result.get("article_correct", False),
        "base_correct": result.get("base_correct", False),
        "distance": result.get("distance", -1),
        "is_correct": result["score"] >= 85,
    }


@api.post("/tests/{test_id}/finish")
async def finish_test(test_id: str, user=DynUser):
    test = await db.select_one("test_sessions", {"id": f"eq.{test_id}", "user_id": f"eq.{user['id']}"})
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")

    answers = await db.select("test_answers", {"session_id": f"eq.{test_id}"})
    total = len(answers)
    avg = round(sum(a["score"] for a in answers) / total, 1) if total else 0.0
    correct = sum(1 for a in answers if a["is_correct"])

    await db.update("test_sessions", {
        "ended_at": now_iso(),
        "total_questions": total,
        "correct_answers": correct,
        "average_score": avg,
    }, {"id": f"eq.{test_id}"})

    return {"ok": True, "avg_score": avg, "total_answers": total}


@api.get("/tests/{test_id}")
async def get_test(test_id: str, user=DynUser):
    test = await db.select_one("test_sessions", {"id": f"eq.{test_id}", "user_id": f"eq.{user['id']}"})
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")

    answers = await db.select("test_answers", {"session_id": f"eq.{test_id}"})
    total = len(answers)
    avg = round(sum(a["score"] for a in answers) / total, 1) if total else 0.0

    word_ids = list({str(a["word_id"]) for a in answers})
    words = await db.select("vocabulary_words",
        {"id": f"in.({','.join(word_ids)})", "user_id": f"eq.{user['id']}"}) if word_ids else []
    word_article = {str(w["id"]): w.get("article", "") for w in words}

    return {
        "test_id": test_id,
        "session_id": str(test.get("set_id", "")),
        "created_at": test.get("started_at", ""),
        "completed": test.get("ended_at") is not None,
        "answers": [
            {
                "word_id": str(a["word_id"]),
                "user_input": a.get("user_input", ""),
                "correct_answer": a.get("correct_german", ""),
                "romanian_translation": a.get("romanian_prompt", ""),
                "article": word_article.get(str(a["word_id"]), ""),
                "score": a.get("score", 0),
                "timestamp": a.get("created_at", "") if isinstance(a.get("created_at"), str) else a.get("created_at", "").isoformat() if a.get("created_at") else "",
            }
            for a in answers
        ],
        "avg_score": avg,
        "total_answers": total,
    }


@api.get("/stats/overview")
async def stats_overview(user=DynUser):
    uid = user["id"]
    total_words = await db.count("vocabulary_words", {"user_id": f"eq.{uid}"})
    total_sessions = await db.count("word_sets", {"user_id": f"eq.{uid}"})

    history = await db.select("test_answers", {"user_id": f"eq.{uid}"}, order="created_at.desc")
    total_attempts = len(history)
    avg_score = round(sum(h["score"] for h in history) / total_attempts, 1) if total_attempts else 0.0
    accuracy = round(100 * sum(1 for h in history if h["score"] >= 85) / total_attempts, 1) if total_attempts else 0.0

    all_words = await db.select("vocabulary_words", {"user_id": f"eq.{uid}"})
    mastered = sum(1 for w in all_words if w.get("repetitions", 0) >= 3 and w.get("last_score", 0) >= 80)

    recent = list(reversed(history[:60]))
    score_history = [
        {"timestamp": h["created_at"] if isinstance(h["created_at"], str) else h["created_at"].isoformat(), "score": h["score"]}
        for h in recent
    ]

    by_word = {}
    for h in history:
        wid = str(h["word_id"])
        s = by_word.setdefault(wid, {"scores": [], "attempts": 0, "last": h})
        s["scores"].append(h["score"])
        s["attempts"] += 1
        s["last"] = h

    word_map = {str(w["id"]): w for w in all_words}
    hardest_list = []
    for wid, s in by_word.items():
        if s["attempts"] >= 1:
            w = word_map.get(wid, {})
            hardest_list.append({
                "word_id": wid,
                "avg_score": round(sum(s["scores"]) / s["attempts"], 1),
                "attempts": s["attempts"],
                "correct_answer": s["last"].get("correct_german", ""),
                "romanian_translation": s["last"].get("romanian_prompt", ""),
                "article": w.get("article", ""),
            })
    hardest_list.sort(key=lambda x: x["avg_score"])
    hardest = hardest_list[:10]

    days = set()
    for h in history:
        ts = h.get("created_at", "")
        if isinstance(ts, datetime):
            days.add(ts.date().isoformat())
        elif isinstance(ts, str):
            try:
                days.add(ts[:10])
            except Exception:
                pass
    today = datetime.now(timezone.utc).date()
    streak = 0
    from datetime import timedelta as _td
    cur = today
    while cur.isoformat() in days:
        streak += 1
        cur = cur - _td(days=1)

    tests = await db.select("test_sessions", {"user_id": f"eq.{uid}", "ended_at": f"not.is.null"}, order="started_at.asc")
    test_scores = []
    for t in tests:
        tid = str(t["id"])
        answers = await db.select("test_answers", {"session_id": f"eq.{tid}"})
        if answers:
            avg = round(sum(a["score"] for a in answers) / len(answers), 1)
        else:
            avg = 0
        started = t.get("started_at", "")
        if isinstance(started, datetime):
            started = started.isoformat()
        test_scores.append({"test_id": tid, "avg_score": avg, "date": str(started)[:10]})

    return {
        "total_words": total_words,
        "total_sessions": total_sessions,
        "total_attempts": total_attempts,
        "avg_score": avg_score,
        "accuracy": accuracy,
        "mastered": mastered,
        "streak_days": streak,
        "score_history": score_history,
        "hardest_words": hardest,
        "test_scores": test_scores,
    }


@api.get("/history")
async def history(limit: int = 100, user=DynUser):
    docs = await db.select("test_answers", {"user_id": f"eq.{user['id']}"}, order="created_at.desc", limit=limit)
    return [
        {
            "id": str(d["id"]),
            "word_id": str(d["word_id"]),
            "user_input": d.get("user_input", ""),
            "correct_answer": d.get("correct_german", ""),
            "romanian_translation": d.get("romanian_prompt", ""),
            "article": d.get("article", ""),
            "score": d.get("score", 0),
            "timestamp": d.get("created_at", ""),
        }
        for d in docs
    ]


@api.get("/")
async def root():
    return {"message": "German Vocab Learner API", "status": "ok"}


app.include_router(api)
