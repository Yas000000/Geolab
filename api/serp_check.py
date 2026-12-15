import asyncio
import re
import time
import traceback

import httpx
from fastapi import FastAPI
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from python_pipeline.heartbeat import json_with_heartbeat
from python_pipeline.serp import ENGINES, QUERY, SerpResult
from python_pipeline.parser import analyze, normalize_text
from python_pipeline.brand_extractor import extract_brands
from python_pipeline.internal_key import require_internal_key

app = FastAPI()
require_internal_key(app)  # only the portal itself may call this

# The "Google & Bing" check (src/lib/serp-check.ts calls this): each tracked prompt's Google AI
# Overview and Bing Copilot answer, through SerpApi, read by the same parser and brand
# extraction as a Live Search's answers. A separate function from run_pipeline so a Live Search
# never waits on, or fails because of, SerpApi.

# SerpApi searches in flight per engine. Its plan limit is per hour (1,000 on the Developer
# plan), not concurrent; the nightly check spaces clients out to stay under it.
PER_ENGINE_CONCURRENCY = 8
# No new search starts after this, leaving time for brand extraction and the portal saving
# the check inside the 800s limit (vercel.json).
SEARCHES_DONE_BY_S = 560
EXTRACTION_DONE_BY_S = 740


def _words(text: str) -> set[str]:
    """A text's words, lower-cased, for checking a brand name is really in an answer."""
    return set(re.findall(r"[a-z0-9]{2,}", normalize_text(text or "").lower()))


class PromptInput(BaseModel):
    text: str
    locationIds: list[str] | None = None


class LocationInput(BaseModel):
    id: str
    label: str
    country: str
    region: str | None = None
    city: str | None = None


class SerpCheckRequest(BaseModel):
    brand: str
    aliases: list[str] | None = None
    exact_match: bool = False
    prompts: list[PromptInput]
    locations: list[LocationInput] | None = None
    engines: list[str] | None = None


@app.post("/api/serp_check")
async def serp_check(payload: SerpCheckRequest) -> StreamingResponse:
    # A space every few seconds while it works, then the JSON (python_pipeline/heartbeat.py).
    return json_with_heartbeat(lambda: _serp_check(payload))


async def _serp_check(payload: SerpCheckRequest) -> dict:
    started = time.monotonic()
    engines = [e for e in (payload.engines or ENGINES) if e in QUERY]
    locations_by_id = {loc.id: loc.model_dump() for loc in (payload.locations or [])}

    # Each prompt once per location it's tracked in (as Live Search asks it), else once.
    seen: set[str] = set()
    asks: list[tuple[str, dict | None]] = []
    for p in payload.prompts:
        text = " ".join(p.text.split())
        if not text or text.lower() in seen:
            continue
        seen.add(text.lower())
        located = [locations_by_id[i] for i in p.locationIds or [] if i in locations_by_id]
        asks += [(text, loc) for loc in (located or [None])]

    semaphores = {e: asyncio.Semaphore(PER_ENGINE_CONCURRENCY) for e in engines}

    async def one(http: httpx.AsyncClient, text: str, location: dict | None, engine: str) -> SerpResult:
        async with semaphores[engine]:
            if time.monotonic() - started > SEARCHES_DONE_BY_S:
                return SerpResult(engine, False, "", error="Not searched: the check ran out of time")
            try:
                return await QUERY[engine](http, text, location)
            except Exception as e:  # one answer's failure must not fail the whole check
                traceback.print_exc()
                return SerpResult(engine, False, "", error=f"{type(e).__name__}: {e}")

    jobs = [(text, loc, engine) for text, loc in asks for engine in engines]
    async with httpx.AsyncClient() as http:
        answers = await asyncio.gather(*(one(http, *job) for job in jobs))

    results = []
    for (text, loc, engine), a in zip(jobs, answers):
        parsed = analyze(a.text, payload.brand, [], payload.aliases or [], exact=payload.exact_match) if a.shown else None
        results.append({
            "promptText": text,
            "locationId": loc["id"] if loc else None,
            "engine": engine,
            "shown": a.shown,
            "responseText": a.text,
            "error": a.error,
            "citations": a.citations,
            "organic": a.organic,
            "searches": a.searches,
            "parsed": {
                "mentioned": bool(parsed and parsed.mentioned),
                "rank": parsed.rank if parsed else None,
                # The tone toward the client and the words around its name, as a Live Search answer
                # keeps them: AI Overview and Copilot count in the Sentiment Score (2026-12-15).
                "sentiment": parsed.sentiment if parsed and parsed.mentioned else "n/a",
                "excerpt": parsed.excerpt if parsed and parsed.mentioned else "",
                "extractedBrands": [],
            },
        })

    # Brand names each answer recommends, the same extraction as a Live Search (keyed by engine
    # and location, then prompt text, which is unique within the check).
    def key(r: dict) -> str:
        return f'{r["engine"]}@{r["locationId"]}' if r["locationId"] else r["engine"]

    by_key: dict[str, dict[str, str]] = {}
    for r in results:
        if r["shown"]:
            by_key.setdefault(key(r), {})[r["promptText"]] = normalize_text(r["responseText"])
    extracted = await extract_brands(by_key, retry_until=started + EXTRACTION_DONE_BY_S) if by_key else {}
    for r in results:
        # Only names the answer actually writes: when SerpApi drops every name from an overview's
        # list ("[name missing]: ..."), the extraction guesses them from the descriptions (a
        # 2026-12-14 test listed "SignUp.com" and "SameTeam" for an overview that names neither).
        words = _words(r["responseText"])
        r["parsed"]["extractedBrands"] = [
            b for b in extracted.get((key(r), r["promptText"]), []) if _words(b) and _words(b) <= words
        ]

    searches = sum(r["searches"] for r in results)
    failed = sum(1 for r in results if r["error"])
    print(f"[serp_check] {len(results)} answers, {searches} SerpApi searches, {failed} failed, "
          f"{time.monotonic() - started:.0f}s")
    return {"results": results, "meta": {"searches": searches, "failed": failed}}
