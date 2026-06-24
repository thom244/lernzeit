"""OpenAI TTS for German pronunciation, with in-memory caching."""
import os
import hashlib
import asyncio
from emergentintegrations.llm.openai import OpenAITextToSpeech

_cache: dict[str, bytes] = {}
_lock = asyncio.Lock()


def _key(text: str, voice: str) -> str:
    return hashlib.sha256(f"{voice}::{text}".encode()).hexdigest()


async def synthesize_german(text: str, voice: str = "alloy") -> bytes:
    """Synthesize German text to mp3 bytes, cached by (voice, text)."""
    text = (text or "").strip()
    if not text:
        return b""
    k = _key(text, voice)
    if k in _cache:
        return _cache[k]
    async with _lock:
        if k in _cache:
            return _cache[k]
        api_key = os.environ["EMERGENT_LLM_KEY"]
        tts = OpenAITextToSpeech(api_key=api_key)
        audio = await tts.generate_speech(text=text, model="tts-1", voice=voice, speed=0.95)
        _cache[k] = audio
        return audio
