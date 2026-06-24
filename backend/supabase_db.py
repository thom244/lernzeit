import os
import httpx


SUPABASE_URL = os.environ["SUPABASE_URL"]
SUPABASE_KEY = os.environ["SUPABASE_KEY"]

_BASE = SUPABASE_URL.rstrip("/") + "/"
_HEADERS = {
    "apikey": SUPABASE_KEY,
    "Content-Type": "application/json",
}


async def _req(method, path, headers=None, params=None, json=None):
    async with httpx.AsyncClient() as client:
        resp = await client.request(
            method, _BASE + path.lstrip("/"),
            headers={**_HEADERS, **(headers or {})},
            params=params, json=json,
        )
        resp.raise_for_status()
        return resp


async def select(table, filters=None, order=None, limit=None, select_cols="*"):
    params = {"select": select_cols}
    if filters:
        params.update(filters)
    if order:
        params["order"] = order
    if limit:
        params["limit"] = str(limit)
    resp = await _req("GET", table, params=params)
    return resp.json()


async def select_one(table, filters, select_cols="*"):
    rows = await select(table, filters, limit=1, select_cols=select_cols)
    return rows[0] if rows else None


async def insert(table, data):
    resp = await _req("POST", table, headers={"Prefer": "return=representation"}, json=data)
    return resp.json()[0]


async def update(table, data, filters):
    resp = await _req("PATCH", table, headers={"Prefer": "return=representation"}, params=filters, json=data)
    if resp.status_code == 204 or not resp.content:
        return None
    rows = resp.json()
    return rows[0] if rows else None


async def delete(table, filters):
    resp = await _req("DELETE", table, params=filters)
    return resp.status_code in (200, 204)


async def count(table, filters=None):
    params = {"select": "id"}
    if filters:
        params.update(filters)
    resp = await _req("GET", table, headers={"Prefer": "count=exact"}, params=params)
    cr = resp.headers.get("content-range", "0-0/0")
    return int(cr.split("/")[-1])
