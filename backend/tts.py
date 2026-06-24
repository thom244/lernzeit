import os
import hashlib
import asyncio
import httpx

_cache: dict[str, bytes] = {}
_lock = asyncio.Lock()

ELEVENLABS_URL = "https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
DEFAULT_VOICE = "21m00Tcm4TlvDq8ikWAM"
_OPENAI_VOICES = {"alloy", "echo", "fable", "onyx", "nova", "shimmer"}


def _key(text: str, voice: str) -> str:
    return hashlib.sha256(f"{voice}::{text}".encode()).hexdigest()


async def synthesize_german(text: str, voice: str = "") -> bytes:
    text = (text or "").strip()
    if not text:
        return b""
    voice = voice or DEFAULT_VOICE
    if voice in _OPENAI_VOICES:
        voice = DEFAULT_VOICE
    k = _key(text, voice)
    if k in _cache:
        return _cache[k]
    async with _lock:
        if k in _cache:
            return _cache[k]
        api_key = os.environ["ELEVENLABS_API_KEY"]
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await client.post(
                ELEVENLABS_URL.format(voice_id=voice),
                headers={
                    "xi-api-key": api_key,
                    "Content-Type": "application/json",
                },
                json={
                    "text": text,
                    "model_id": "eleven_multilingual_v2",
                    "voice_settings": {
                        "stability": 0.5,
                        "similarity_boost": 0.5,
                    },
                },
            )
            resp.raise_for_status()
            audio = resp.content
        _cache[k] = audio
        return audio
