"""Levenshtein distance, scoring, and spaced repetition logic."""
import random
from datetime import datetime, timezone, timedelta


def levenshtein(a: str, b: str) -> int:
    if a == b:
        return 0
    if not a:
        return len(b)
    if not b:
        return len(a)
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        curr = [i]
        for j, cb in enumerate(b, 1):
            cost = 0 if ca == cb else 1
            curr.append(min(curr[-1] + 1, prev[j] + 1, prev[j - 1] + cost))
        prev = curr
    return prev[-1]


ARTICLES = {"der", "die", "das"}


def parse_german(text: str):
    """Return (article, base_word). Article may be empty string."""
    text = (text or "").strip().lower()
    parts = text.split()
    if len(parts) >= 2 and parts[0] in ARTICLES:
        return parts[0], " ".join(parts[1:]).strip()
    return "", text


def normalize(s: str) -> str:
    return (s or "").strip().lower()


def evaluate_answer(user_input: str, correct_german: str):
    """Return dict with score, distance, user_article, correct_article,
    article_correct, base_correct."""
    user_art, user_base = parse_german(user_input)
    correct_art, correct_base = parse_german(correct_german)

    user_base_n = normalize(user_base)
    correct_base_n = normalize(correct_base)
    distance = levenshtein(user_base_n, correct_base_n)

    article_correct = (user_art == correct_art) or (not correct_art)
    base_exact = distance == 0
    minor_typo = 0 < distance <= 2 and len(correct_base_n) >= 3

    if base_exact and article_correct:
        score = 100
    elif base_exact and not article_correct:
        score = 75  # 70-80 band
    elif minor_typo and article_correct:
        # 85-95 band, closer distance => higher
        score = 95 if distance == 1 else 85
    elif minor_typo and not article_correct:
        score = (95 if distance == 1 else 85) - 20
    else:
        # Severe typo / wrong word: scale 0-50 based on similarity
        max_len = max(len(correct_base_n), 1)
        similarity = max(0.0, 1.0 - distance / max_len)
        score = int(round(similarity * 50))
        if not article_correct:
            score = max(0, score - 10)

    score = max(0, min(100, score))
    return {
        "score": score,
        "distance": distance,
        "user_article": user_art,
        "correct_article": correct_art,
        "user_base": user_base_n,
        "correct_base": correct_base_n,
        "article_correct": article_correct,
        "base_correct": base_exact,
    }


def update_spaced_repetition(word: dict, score: int) -> dict:
    """Return updated SR fields. word has ease_factor, interval_days, repetitions."""
    ease = float(word.get("ease_factor", 2.5))
    interval = int(word.get("interval_days", 1))
    reps = int(word.get("repetitions", 0))

    if score < 60:
        reps = 0
        interval = 1
        ease = max(1.3, ease - 0.2)
    else:
        reps += 1
        if reps == 1:
            interval = 1
        elif reps == 2:
            interval = 3
        else:
            interval = max(1, int(round(interval * ease)))
        # ease tweak: bonus for 100, slight bonus for >=85
        if score == 100:
            ease = min(3.0, ease + 0.1)
        elif score >= 85:
            ease = min(3.0, ease + 0.05)
        else:
            ease = max(1.3, ease - 0.05)

    next_review = datetime.now(timezone.utc) + timedelta(days=interval)
    return {
        "ease_factor": round(ease, 2),
        "interval_days": interval,
        "repetitions": reps,
        "last_score": score,
        "next_review_date": next_review.isoformat(),
    }


def reinsert_position(current_index: int, queue_len: int) -> int:
    """Return new index where to reinsert wrong word (2-5 after current)."""
    offset = random.randint(2, 5)
    return min(queue_len, current_index + 1 + offset)
