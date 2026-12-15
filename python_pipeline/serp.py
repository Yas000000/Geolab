"""
Google's AI Overview and Bing Copilot answers, fetched through SerpApi (the "Google & Bing"
tab, the user's go-ahead 2026-12-14). Neither Google nor Microsoft offers an API for these, so
SerpApi runs the searches like a browser and returns the answer in parts: paragraphs, headings,
lists, tables and the sources it cites. Each part is written back out here as plain markdown,
so the same parser and brand extraction the four AI platforms use (parser.analyze,
brand_extractor.extract_brands) can read it.

What the live tests showed (2026-12-14, 18 searches):
- Google shows an AI Overview for most buying prompts, but usually lazy-loads it: the first
  search returns only a page_token, and a second search (engine=google_ai_overview) fetches the
  overview. The token expires within a minute, so it's fetched straight away. Both count as
  searches on the SerpApi plan.
- SerpApi sometimes drops a company's name from an AI Overview list item (": Based in Searcy,
  Arkansas..."), and sometimes leaves an internal id after one ("Beck & Pollitzer
  _bzwga7yHBbihptQPn8SIkAY_32 :"). Ids are removed; a missing name is marked "[name missing]".
- Bing Copilot answers every prompt, with names in numbered headings, lists and tables.
"""

import asyncio
import logging
import os
import re
from dataclasses import dataclass, field
from urllib.parse import urlsplit

import httpx

# SerpApi takes its key in the URL (api_key=...), and httpx logs every request's full URL at
# INFO, so until 2026-12-15 every search wrote the key into Vercel's logs. Only its warnings now.
logging.getLogger("httpx").setLevel(logging.WARNING)
_KEY_IN_TEXT = re.compile(r"api_key=[^&\s\"']+")


def _scrub(text: str) -> str:
    """An error message with the key taken out (an httpx error can quote the request URL)."""
    return _KEY_IN_TEXT.sub("api_key=***", text)


SERPAPI_URL = "https://serpapi.com/search.json"
ENGINES = ("google_ai_overview", "bing_copilot")
# SerpApi can take a while (Copilot ~10-20s); one slow search mustn't hold a run for long.
TIMEOUT_S = 90.0
RETRY_PAUSE_S = 5.0
# Where a prompt with no location is searched from: the clients are US businesses.
DEFAULT_COUNTRY = "us"
DEFAULT_PLACE = "United States"


@dataclass
class SerpResult:
    engine: str
    shown: bool  # Google showed an AI Overview / Copilot answered
    text: str  # the answer as markdown ("" when not shown or the search failed)
    citations: list = field(default_factory=list)  # [{"url", "title", "domain"}], in the answer's order
    searches: int = 0  # SerpApi searches this used (cached and failed ones are free)
    error: str | None = None  # the search failed: the answer is left out, not counted as "not shown"
    # Google only: the regular results on the same search's first page, [{"position", "url", "title",
    # "domain"}] (ads and map listings aren't among them); None when that search itself failed.
    organic: list | None = None


def _domain_of(url: str) -> str:
    host = urlsplit(url).hostname or ""
    return host[4:] if host.startswith("www.") else host


_HIGHLIGHT = re.compile(r"\[Highlight (?:start|end)\]")
# SerpApi's internal ids, left in some names: "Beck & Pollitzer _bzwga7yHBbihptQPn8SIkAY_32 :".
_STRAY_ID = re.compile(r"\s*\b_[A-Za-z0-9-]{12,}_\d+\b\s*")


def _clean(s: str | None) -> str:
    s = _HIGHLIGHT.sub("", s or "")
    s = _STRAY_ID.sub(" ", s)
    s = re.sub(r"\s+([:,.;])", r"\1", s)  # "Name :" -> "Name:"
    return re.sub(r"\s+", " ", s).strip()


def _item_text(item: dict) -> str:
    """One list item as a line: its name and description, or the place / product it shows."""
    snippet = _clean(item.get("snippet"))
    if item.get("local_result"):
        title = _clean(item["local_result"].get("title"))
        return f"{title}: {snippet}" if snippet else title
    if item.get("shopping_result"):
        shop = item["shopping_result"]
        title = _clean(shop.get("title"))
        price = shop.get("price")
        return f"{title} ({price})" if price else title
    title = _clean(item.get("title"))
    if title:
        return f"{title}: {snippet}" if snippet else title
    # The name SerpApi dropped: ": Based in Searcy, Arkansas..." / "(SIC): Provides..."
    if snippet.startswith(":"):
        return f"[name missing]{snippet}"
    return snippet


def _render(blocks: list | None, indent: str = "") -> list[str]:
    lines: list[str] = []
    for b in blocks or []:
        kind = b.get("type")
        if kind == "heading":
            text = _clean(b.get("snippet") or b.get("title"))
            if text:
                level = b.get("level") if isinstance(b.get("level"), int) else 3
                lines += [f"{'#' * max(1, min(level, 6))} {text}", ""]
        elif kind == "list":
            for item in b.get("list") or []:
                text = _item_text(item)
                if text:
                    lines.append(f"{indent}- {text}")
                # Lists inside a list item, and parts inside it, one level in.
                if item.get("list"):
                    lines += _render([{"type": "list", "list": item["list"]}], indent + "  ")
                if item.get("text_blocks"):
                    lines += _render(item["text_blocks"], indent + "  ")
            lines.append("")
        elif kind == "table":
            rows = [[_clean(str(c)) for c in row] for row in (b.get("table") or [])]
            headers = [_clean(str(h)) for h in (b.get("headers") or [])]
            if headers or rows:
                width = max(len(headers), *(len(r) for r in rows)) if rows else len(headers)
                head = headers or [""] * width
                lines.append("| " + " | ".join(head) + " |")
                lines.append("| " + " | ".join("---" for _ in head) + " |")
                lines += ["| " + " | ".join(r) + " |" for r in rows]
                lines.append("")
        else:  # paragraph, and anything else with text (code blocks, quotes)
            text = _clean(b.get("snippet") or b.get("code") or b.get("title"))
            if text:
                lines += [f"{indent}{text}", ""]
            if b.get("text_blocks"):
                lines += _render(b["text_blocks"], indent)
    return lines


def to_markdown(blocks: list | None) -> str:
    return re.sub(r"\n{3,}", "\n\n", "\n".join(_render(blocks))).strip()


def _organic(results: list | None) -> list[dict]:
    """Google's regular results on the page, by position (the user asked for these, 2026-12-14)."""
    out, seen = [], set()
    for i, r in enumerate(sorted(results or [], key=lambda r: r.get("position") or 0)):
        url = (r.get("link") or "").strip()
        if not url or url in seen:
            continue
        seen.add(url)
        out.append({
            "position": r.get("position") or i + 1,
            "url": url,
            "title": _clean(r.get("title")) or None,
            "domain": _domain_of(url),
        })
    return out


def _citations(references: list | None) -> list[dict]:
    """The answer's sources in its own order, one per page."""
    out, seen = [], set()
    for r in sorted(references or [], key=lambda r: r.get("index", 0)):
        url = (r.get("link") or "").strip()
        if not url or url in seen:
            continue
        seen.add(url)
        title = _clean(r.get("title")) or _clean(r.get("source")) or None
        out.append({"url": url, "title": title, "domain": _domain_of(url)})
    return out


class SerpApiError(Exception):
    pass


async def _search(http: httpx.AsyncClient, params: dict) -> dict:
    """One SerpApi search. Raises SerpApiError for a failed search (SerpApi doesn't count those);
    a search Google answered with nothing comes back as {"_empty": True}."""
    key = os.environ.get("SERPAPI_KEY")
    if not key:
        raise SerpApiError("SERPAPI_KEY isn't set")
    last: Exception | None = None
    for attempt in range(2):
        try:
            res = await http.get(SERPAPI_URL, params={**params, "api_key": key}, timeout=TIMEOUT_S)
            data = res.json() if res.content else {}
            error = data.get("error") if isinstance(data, dict) else None
            if error and "hasn't returned any results" in error:
                return {"_empty": True}
            if res.status_code == 429 or res.status_code >= 500:
                raise SerpApiError(f"SerpApi returned {res.status_code}: {error or res.text[:200]}")
            if error or res.status_code != 200:
                # A bad request (a location SerpApi doesn't know, out of searches) won't pass on a retry.
                raise SerpApiError(f"SerpApi: {error or res.status_code}")
            return data
        except (httpx.HTTPError, SerpApiError, ValueError) as e:
            last = e
            retryable = isinstance(e, (httpx.HTTPError, ValueError)) or "returned 429" in str(e) or "returned 5" in str(e)
            if attempt == 0 and retryable:
                await asyncio.sleep(RETRY_PAUSE_S)
                continue
            break
    raise SerpApiError(_scrub(str(last) if isinstance(last, SerpApiError) else f"{type(last).__name__}: {last}"))


async def _search_located(http: httpx.AsyncClient, params: dict, place: str | None) -> dict:
    """With the location when there is one; if SerpApi doesn't know that place name, without it."""
    if not place:
        return await _search(http, params)
    try:
        return await _search(http, {**params, "location": place})
    except SerpApiError as e:
        if "location" not in str(e).lower():
            raise
        return await _search(http, params)


async def google_ai_overview(http: httpx.AsyncClient, prompt: str, location: dict | None) -> SerpResult:
    engine = "google_ai_overview"
    params = {
        "engine": "google",
        "q": prompt,
        "hl": "en",  # AI Overviews only show in English
        "gl": (location or {}).get("country", DEFAULT_COUNTRY).lower(),
    }
    searches = 0
    organic = None
    try:
        data = await _search_located(http, params, (location or {}).get("label"))
        searches += 0 if data.get("_empty") else 1
        # The same page's regular results: no extra search.
        organic = _organic(data.get("organic_results"))
        overview = data.get("ai_overview")
        if not overview:
            return SerpResult(engine, False, "", searches=searches, organic=organic)
        if overview.get("page_token") and not overview.get("text_blocks"):
            # Lazy-loaded: fetch it now, before the token expires (about a minute).
            follow = await _search(http, {"engine": "google_ai_overview", "page_token": overview["page_token"]})
            searches += 0 if follow.get("_empty") else 1
            overview = follow.get("ai_overview") or {}
            if not overview.get("text_blocks"):
                return SerpResult(engine, False, "", searches=searches, organic=organic,
                                  error=overview.get("error") or "Google announced an AI Overview but it didn't load")
        if overview.get("error"):
            return SerpResult(engine, False, "", searches=searches, organic=organic, error=str(overview["error"]))
        text = to_markdown(overview.get("text_blocks"))
        if not text:
            return SerpResult(engine, False, "", searches=searches, organic=organic)
        return SerpResult(engine, True, text, _citations(overview.get("references")), searches, organic=organic)
    except SerpApiError as e:
        return SerpResult(engine, False, "", searches=searches, organic=organic, error=str(e))


async def bing_copilot(http: httpx.AsyncClient, prompt: str, location: dict | None) -> SerpResult:
    engine = "bing_copilot"
    searches = 0
    try:
        # Copilot takes only a place name (no country code); without one SerpApi's proxy picks it.
        data = await _search_located(http, {"engine": "bing_copilot", "q": prompt},
                                     (location or {}).get("label") or DEFAULT_PLACE)
        searches += 0 if data.get("_empty") else 1
        text = to_markdown(data.get("text_blocks"))
        if not text:
            return SerpResult(engine, False, "", searches=searches, error="Copilot gave no answer")
        return SerpResult(engine, True, text, _citations(data.get("references")), searches)
    except SerpApiError as e:
        return SerpResult(engine, False, "", searches=searches, error=str(e))


QUERY = {"google_ai_overview": google_ai_overview, "bing_copilot": bing_copilot}
