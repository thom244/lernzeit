"""DeepL translation client."""
import os
import httpx


DEEPL_FREE_URL = "https://api-free.deepl.com/v2/translate"
DEEPL_PRO_URL = "https://api.deepl.com/v2/translate"


def _endpoint() -> str:
    key = os.environ.get("DEEPL_API_KEY", "")
    return DEEPL_FREE_URL if key.endswith(":fx") else DEEPL_PRO_URL


async def translate_de_to_ro(text: str) -> str:
    key = os.environ.get("DEEPL_API_KEY")
    if not key:
        raise RuntimeError("DEEPL_API_KEY missing")
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            _endpoint(),
            headers={"Authorization": f"DeepL-Auth-Key {key}"},
            data={
                "text": text,
                "source_lang": "DE",
                "target_lang": "RO",
            },
        )
        resp.raise_for_status()
        data = resp.json()
        return data["translations"][0]["text"]
