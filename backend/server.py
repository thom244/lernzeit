"""Main FastAPI application for German vocabulary learner."""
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
from motor.motor_asyncio import AsyncIOMotorClient
from bson import ObjectId
from pydantic import BaseModel, EmailStr, Field

from auth_utils import (
    hash_password, verify_password,
    create_access_token, create_refresh_token,
    set_auth_cookies, clear_auth_cookies,
    get_current_user_factory, decode_token,
)
from scoring import evaluate_answer, parse_german, update_spaced_repetition
from translator import translate_de_to_ro
from tts import synthesize_german


# ---------- DB ----------
mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]

# ---------- App ----------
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


# ---------- Pydantic models ----------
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


# ---------- Auth dependency ----------
get_current_user = None  # set after startup


def _user_dep():
    async def dep(request: Request):
        return await get_current_user(request)
    return dep


CurrentUser = Depends(_user_dep())


# ---------- Helpers ----------
def oid(s: str) -> ObjectId:
    try:
        return ObjectId(s)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid id")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def serialize_word(doc: dict) -> dict:
    return {
        "id": str(doc["_id"]),
        "session_id": str(doc["session_id"]),
        "german_word": doc["german_word"],
        "base_word": doc.get("base_word", ""),
        "article": doc.get("article", ""),
        "romanian_translation": doc.get("romanian_translation", ""),
        "ease_factor": float(doc.get("ease_factor", 2.5)),
        "interval": int(doc.get("interval", 1)),
        "repetitions": int(doc.get("repetitions", 0)),
        "last_score": int(doc.get("last_score", 0)),
        "next_review_date": doc.get("next_review_date", now_iso()),
    }


# ---------- Startup ----------
@app.on_event("startup")
async def on_startup():
    global get_current_user
    get_current_user = await get_current_user_factory(db)
    await db.users.create_index("email", unique=True)
    await db.sessions.create_index("user_id")
    await db.words.create_index([("user_id", 1), ("session_id", 1)])
    await db.words.create_index("next_review_date")
    await db.test_history.create_index([("user_id", 1), ("timestamp", -1)])
    await db.tests.create_index([("user_id", 1), ("created_at", -1)])

    # Seed admin
    admin_email = os.environ.get("ADMIN_EMAIL", "admin@vocab.app")
    admin_password = os.environ.get("ADMIN_PASSWORD", "admin123")
    existing = await db.users.find_one({"email": admin_email})
    if existing is None:
        await db.users.insert_one({
            "email": admin_email,
            "password_hash": hash_password(admin_password),
            "name": "Admin",
            "role": "admin",
            "created_at": now_iso(),
        })
        logger.info("Seeded admin user")
    elif not verify_password(admin_password, existing["password_hash"]):
        await db.users.update_one(
            {"email": admin_email},
            {"$set": {"password_hash": hash_password(admin_password)}},
        )


@app.on_event("shutdown")
async def on_shutdown():
    client.close()


# ---------- Auth endpoints ----------
@api.post("/auth/register", response_model=UserOut)
async def register(body: RegisterIn, response: Response):
    email = body.email.lower().strip()
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=400, detail="Email already registered")
    doc = {
        "email": email,
        "password_hash": hash_password(body.password),
        "name": body.name or email.split("@")[0],
        "role": "user",
        "created_at": now_iso(),
    }
    result = await db.users.insert_one(doc)
    uid = str(result.inserted_id)
    set_auth_cookies(response, create_access_token(uid, email), create_refresh_token(uid))
    return UserOut(id=uid, email=email, name=doc["name"], role="user")


@api.post("/auth/login", response_model=UserOut)
async def login(body: LoginIn, response: Response):
    email = body.email.lower().strip()
    user = await db.users.find_one({"email": email})
    if not user or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    uid = str(user["_id"])
    set_auth_cookies(response, create_access_token(uid, email), create_refresh_token(uid))
    return UserOut(id=uid, email=email, name=user.get("name"), role=user.get("role", "user"))


@api.post("/auth/logout")
async def logout(response: Response):
    clear_auth_cookies(response)
    return {"ok": True}


@api.get("/auth/me", response_model=UserOut)
async def me(user=CurrentUser):
    return UserOut(id=user["id"], email=user["email"], name=user.get("name"), role=user.get("role", "user"))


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
    user = await db.users.find_one({"_id": oid(uid)})
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    set_auth_cookies(response, create_access_token(uid, user["email"]), create_refresh_token(uid))
    return {"ok": True}


# ---------- Translation ----------
@api.post("/translate")
async def translate(body: TranslateIn, user=CurrentUser):
    if not body.text.strip():
        return {"translation": ""}
    try:
        translation = await translate_de_to_ro(body.text.strip())
        return {"translation": translation}
    except Exception as e:
        logger.exception("DeepL translation failed")
        raise HTTPException(status_code=502, detail=f"Translation failed: {e}")


# ---------- Text-to-Speech ----------
@api.post("/tts")
async def tts(body: TTSIn, user=CurrentUser):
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


# ---------- Sessions ----------
async def _session_stats(user_id: str, session_id: ObjectId) -> dict:
    words = await db.words.find({"user_id": user_id, "session_id": session_id}).to_list(2000)
    if not words:
        return {"word_count": 0, "mastered_count": 0, "avg_score": 0.0}
    mastered = sum(1 for w in words if w.get("repetitions", 0) >= 3 and w.get("last_score", 0) >= 80)
    scores = [w.get("last_score", 0) for w in words if w.get("last_score", 0) > 0]
    avg = round(sum(scores) / len(scores), 1) if scores else 0.0
    return {"word_count": len(words), "mastered_count": mastered, "avg_score": avg}


@api.post("/sessions", response_model=SessionOut)
async def create_session(body: SessionCreate, user=CurrentUser):
    doc = {
        "user_id": user["id"],
        "name": body.name.strip(),
        "created_at": now_iso(),
    }
    result = await db.sessions.insert_one(doc)
    return SessionOut(id=str(result.inserted_id), name=doc["name"], created_at=doc["created_at"])


@api.get("/sessions", response_model=List[SessionOut])
async def list_sessions(user=CurrentUser):
    sessions = await db.sessions.find({"user_id": user["id"]}).sort("created_at", -1).to_list(500)
    out = []
    for s in sessions:
        stats = await _session_stats(user["id"], s["_id"])
        out.append(SessionOut(
            id=str(s["_id"]),
            name=s["name"],
            created_at=s["created_at"],
            **stats,
        ))
    return out


@api.get("/sessions/{session_id}", response_model=SessionOut)
async def get_session(session_id: str, user=CurrentUser):
    s = await db.sessions.find_one({"_id": oid(session_id), "user_id": user["id"]})
    if not s:
        raise HTTPException(status_code=404, detail="Session not found")
    stats = await _session_stats(user["id"], s["_id"])
    return SessionOut(id=str(s["_id"]), name=s["name"], created_at=s["created_at"], **stats)


@api.delete("/sessions/{session_id}")
async def delete_session(session_id: str, user=CurrentUser):
    sid = oid(session_id)
    res = await db.sessions.delete_one({"_id": sid, "user_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Session not found")
    await db.words.delete_many({"session_id": sid, "user_id": user["id"]})
    return {"ok": True}


@api.get("/sessions/{session_id}/stats")
async def session_stats_detail(session_id: str, user=CurrentUser):
    sid = oid(session_id)
    session = await db.sessions.find_one({"_id": sid, "user_id": user["id"]})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    words = await db.words.find({"user_id": user["id"], "session_id": sid}).to_list(2000)
    word_ids = [w["_id"] for w in words]
    history = await db.test_history.find({
        "user_id": user["id"],
        "word_id": {"$in": word_ids},
    }).sort("timestamp", 1).to_list(5000)

    total_attempts = len(history)
    avg_score = round(sum(h["score"] for h in history) / total_attempts, 1) if total_attempts else 0.0
    correct = sum(1 for h in history if h["score"] >= 85)
    accuracy = round(100 * correct / total_attempts, 1) if total_attempts else 0.0
    mastered = sum(1 for w in words if w.get("repetitions", 0) >= 3 and w.get("last_score", 0) >= 80)
    tests_taken = await db.tests.count_documents({"user_id": user["id"], "session_id": sid, "completed": True})

    score_history = [{"timestamp": h["timestamp"], "score": h["score"]} for h in history]

    # Per-word stats
    by_word = {}
    for h in history:
        wid = str(h["word_id"])
        s = by_word.setdefault(wid, {"attempts": 0, "total_score": 0, "scores": []})
        s["attempts"] += 1
        s["total_score"] += h["score"]
        s["scores"].append(h["score"])

    per_word = []
    for w in words:
        wid = str(w["_id"])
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

    return {
        "session": {
            "id": str(session["_id"]),
            "name": session["name"],
            "created_at": session.get("created_at"),
        },
        "totals": {
            "words": len(words),
            "mastered": mastered,
            "total_attempts": total_attempts,
            "avg_score": avg_score,
            "accuracy": accuracy,
            "tests_taken": tests_taken,
        },
        "score_history": score_history,
        "per_word": per_word,
    }


# ---------- Words ----------
@api.post("/words", response_model=WordOut)
async def create_word(body: WordCreate, user=CurrentUser):
    session = await db.sessions.find_one({"_id": oid(body.session_id), "user_id": user["id"]})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    german = body.german_word.strip()
    article, base = parse_german(german)
    # Auto-translate if not provided
    romanian = (body.romanian_translation or "").strip()
    if not romanian:
        try:
            romanian = await translate_de_to_ro(german)
        except Exception as e:
            logger.warning(f"Translation failed during word create: {e}")
            romanian = ""

    doc = {
        "user_id": user["id"],
        "session_id": session["_id"],
        "german_word": german,
        "base_word": base,
        "article": article,
        "romanian_translation": romanian,
        "ease_factor": 2.5,
        "interval": 1,
        "repetitions": 0,
        "last_score": 0,
        "next_review_date": now_iso(),
        "created_at": now_iso(),
    }
    result = await db.words.insert_one(doc)
    doc["_id"] = result.inserted_id
    return serialize_word(doc)


@api.get("/sessions/{session_id}/words", response_model=List[WordOut])
async def list_words(session_id: str, user=CurrentUser):
    sid = oid(session_id)
    words = await db.words.find({"user_id": user["id"], "session_id": sid}).sort("created_at", -1).to_list(2000)
    return [serialize_word(w) for w in words]


@api.delete("/words/{word_id}")
async def delete_word(word_id: str, user=CurrentUser):
    res = await db.words.delete_one({"_id": oid(word_id), "user_id": user["id"]})
    if res.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Word not found")
    return {"ok": True}


# ---------- Tests ----------
@api.post("/tests/start")
async def start_test(body: TestStartIn, user=CurrentUser):
    sid = oid(body.session_id)
    session = await db.sessions.find_one({"_id": sid, "user_id": user["id"]})
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    now = now_iso()
    # Words due for review (next_review_date <= now). If none due, use all words.
    cursor = db.words.find({
        "user_id": user["id"],
        "session_id": sid,
        "next_review_date": {"$lte": now},
    })
    due = await cursor.to_list(2000)
    if not due:
        due = await db.words.find({"user_id": user["id"], "session_id": sid}).to_list(2000)
    if not due:
        raise HTTPException(status_code=400, detail="No words in this session yet")

    random.shuffle(due)
    selected = due[:20]
    test_doc = {
        "user_id": user["id"],
        "session_id": sid,
        "word_ids": [w["_id"] for w in selected],
        "created_at": now,
        "completed": False,
        "answers": [],  # list of {word_id, user_input, score, correct_answer, timestamp}
    }
    result = await db.tests.insert_one(test_doc)
    return {
        "test_id": str(result.inserted_id),
        "session_name": session["name"],
        "total_unique": len(selected),
        "words": [
            {
                "id": str(w["_id"]),
                "romanian_translation": w.get("romanian_translation", ""),
                "german_word": w["german_word"],
                "article": w.get("article", ""),
                "base_word": w.get("base_word", ""),
            }
            for w in selected
        ],
    }


@api.post("/tests/submit")
async def submit_answer(body: TestSubmitIn, user=CurrentUser):
    test = await db.tests.find_one({"_id": oid(body.test_id), "user_id": user["id"]})
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")
    word = await db.words.find_one({"_id": oid(body.word_id), "user_id": user["id"]})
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

    # Update SR
    sr = update_spaced_repetition(word, result["score"])
    await db.words.update_one({"_id": word["_id"]}, {"$set": sr})

    # Record in test history
    history_doc = {
        "user_id": user["id"],
        "session_id": word["session_id"],
        "word_id": word["_id"],
        "test_id": test["_id"],
        "user_input": "" if body.skipped else body.user_input,
        "correct_answer": correct,
        "romanian_translation": word.get("romanian_translation", ""),
        "article": word.get("article", ""),
        "score": result["score"],
        "skipped": body.skipped,
        "timestamp": now_iso(),
    }
    await db.test_history.insert_one(history_doc)

    # Append to test answers
    await db.tests.update_one(
        {"_id": test["_id"]},
        {"$push": {"answers": {
            "word_id": str(word["_id"]),
            "user_input": history_doc["user_input"],
            "correct_answer": correct,
            "romanian_translation": history_doc["romanian_translation"],
            "article": history_doc["article"],
            "score": result["score"],
            "skipped": body.skipped,
            "timestamp": history_doc["timestamp"],
        }}},
    )

    return {
        "score": result["score"],
        "correct_answer": correct,
        "article_correct": result["article_correct"],
        "base_correct": result["base_correct"],
        "distance": result["distance"],
        "is_correct": result["score"] >= 85,  # used to decide reinsertion client-side
    }


@api.post("/tests/{test_id}/finish")
async def finish_test(test_id: str, user=CurrentUser):
    test = await db.tests.find_one({"_id": oid(test_id), "user_id": user["id"]})
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")
    await db.tests.update_one(
        {"_id": test["_id"]},
        {"$set": {"completed": True, "finished_at": now_iso()}},
    )
    answers = test.get("answers", [])
    if answers:
        avg = round(sum(a["score"] for a in answers) / len(answers), 1)
    else:
        avg = 0.0
    return {"ok": True, "avg_score": avg, "total_answers": len(answers)}


@api.get("/tests/{test_id}")
async def get_test(test_id: str, user=CurrentUser):
    test = await db.tests.find_one({"_id": oid(test_id), "user_id": user["id"]})
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")
    answers = test.get("answers", [])
    avg = round(sum(a["score"] for a in answers) / len(answers), 1) if answers else 0.0
    return {
        "test_id": str(test["_id"]),
        "session_id": str(test["session_id"]),
        "created_at": test["created_at"],
        "completed": test.get("completed", False),
        "answers": answers,
        "avg_score": avg,
        "total_answers": len(answers),
    }


# ---------- Statistics ----------
@api.get("/stats/overview")
async def stats_overview(user=CurrentUser):
    uid = user["id"]
    total_words = await db.words.count_documents({"user_id": uid})
    total_sessions = await db.sessions.count_documents({"user_id": uid})
    history = await db.test_history.find({"user_id": uid}).sort("timestamp", -1).to_list(1000)
    total_attempts = len(history)
    avg_score = round(sum(h["score"] for h in history) / total_attempts, 1) if total_attempts else 0.0
    accuracy = round(
        100 * sum(1 for h in history if h["score"] >= 85) / total_attempts, 1
    ) if total_attempts else 0.0
    mastered = await db.words.count_documents({
        "user_id": uid,
        "repetitions": {"$gte": 3},
        "last_score": {"$gte": 80},
    })

    # Score history (last 30 attempts, oldest -> newest)
    recent = list(reversed(history[:60]))
    score_history = [
        {"timestamp": h["timestamp"], "score": h["score"]} for h in recent
    ]

    # Hardest words: lowest avg score, group by word_id
    hardest_pipeline = [
        {"$match": {"user_id": uid}},
        {"$group": {
            "_id": "$word_id",
            "avg_score": {"$avg": "$score"},
            "attempts": {"$sum": 1},
            "last_input": {"$last": "$user_input"},
            "correct_answer": {"$last": "$correct_answer"},
            "romanian_translation": {"$last": "$romanian_translation"},
            "article": {"$last": "$article"},
        }},
        {"$match": {"attempts": {"$gte": 1}}},
        {"$sort": {"avg_score": 1}},
        {"$limit": 10},
    ]
    hardest = []
    async for row in db.test_history.aggregate(hardest_pipeline):
        hardest.append({
            "word_id": str(row["_id"]),
            "avg_score": round(row["avg_score"], 1),
            "attempts": row["attempts"],
            "correct_answer": row["correct_answer"],
            "romanian_translation": row["romanian_translation"],
            "article": row["article"],
        })

    # Streak: consecutive days with at least one test attempt
    days = set()
    for h in history:
        ts = h["timestamp"]
        try:
            day = ts[:10]
            days.add(day)
        except Exception:
            pass
    today = datetime.now(timezone.utc).date()
    streak = 0
    from datetime import timedelta as _td
    cur = today
    while cur.isoformat() in days:
        streak += 1
        cur = cur - _td(days=1)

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
    }


@api.get("/history")
async def history(limit: int = 100, user=CurrentUser):
    docs = await db.test_history.find({"user_id": user["id"]}).sort("timestamp", -1).to_list(limit)
    return [
        {
            "id": str(d["_id"]),
            "word_id": str(d["word_id"]),
            "user_input": d.get("user_input", ""),
            "correct_answer": d.get("correct_answer", ""),
            "romanian_translation": d.get("romanian_translation", ""),
            "article": d.get("article", ""),
            "score": d.get("score", 0),
            "skipped": d.get("skipped", False),
            "timestamp": d.get("timestamp"),
        }
        for d in docs
    ]


@api.get("/")
async def root():
    return {"message": "German Vocab Learner API", "status": "ok"}


app.include_router(api)
