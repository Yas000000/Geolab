"""
Extracts a clean, ranked list of brand/company names mentioned in each AI response.

Ported from geo-rank-checker/brand_extractor.py. The source runs its 15-response
batches through the Anthropic API sequentially, one `for` loop iteration at a
time; this version gathers all batches concurrently via `asyncio.gather` instead,
since batches have no cross-batch state dependency (unlike geo_prompt_engine.py's
category calls) -- a safe, speed-only deviation. The per-batch try/except is
preserved so one bad batch doesn't fail the others, matching the source's
"partial results survive" behavior. Last synced 2026-11-06 (through
geo-rank-checker dba814e).

Reads each WHOLE answer (2026-12-07, the user's go-ahead): it used to send only
the first 2,000 characters, and over half of Live Search answers are longer, so
brands named further down (RXO, Coyote and others in PEI's answers; PEI itself
as item 8 of one Claude answer) were missing from share of voice and the
competitor tables. Answers run to about 12,000 characters, so a batch of 15
stays well inside the model's context and the 4,096-token reply.
"""

import asyncio
import json
import os
import time

import anthropic

_client: anthropic.AsyncAnthropic | None = None
BATCH_SIZE = 15

_SYSTEM = (
    "You extract brand and company names from AI-generated answers. "
    "Return only valid JSON."
)

_PROMPT = """\
For each AI response below, extract every distinct company, brand, or product name that
is recommended or listed as an option for the buyer's question. List them in the order
they are ranked or first mentioned. Do not include generic terms, materials, or
descriptive phrases -- only actual company/brand/product names. Do not include investors,
backers, parent companies or partners that are only mentioned while describing another
option (e.g. "LangChain - Backed by Sequoia Capital" gives LangChain, not Sequoia Capital).

Responses to analyze (JSON array):
{responses_json}

Return ONLY valid JSON with no prose or markdown fencing:
{{
  "results": [
    {{"index": <int, 0-based index matching input>, "brands": ["Brand One", "Brand Two", ...]}}
  ]
}}
If a response names no companies/brands, return an empty array for "brands".
"""


def _get_client() -> anthropic.AsyncAnthropic:
    global _client
    if _client is None:
        _client = anthropic.AsyncAnthropic(api_key=os.environ.get("ANTHROPIC_API_KEY"))
    return _client


async def _run_batch(batch: list[dict], result_map: dict, batch_num: int) -> bool:
    """False when the call itself failed (worth one retry); True once it answered."""
    client = _get_client()
    # Index the payload locally (0-based within THIS batch), not by each item's
    # global position. Synced from geo-rank-checker 86e1889: a batch sent with
    # global indices (e.g. 15-29) came back renumbered from 0 on a real run, so
    # none matched index_map and the whole batch was silently dropped.
    payload = [{"index": i, "response": it["response"]} for i, it in enumerate(batch)]
    prompt_text = _PROMPT.format(responses_json=json.dumps(payload, ensure_ascii=False, indent=2))

    try:
        msg = await client.messages.create(
            model="claude-sonnet-4-6",
            max_tokens=4096,
            # Deterministic (synced from geo-rank-checker dba814e) -- otherwise the
            # same answer can yield different brand names run to run, which this
            # portal would show as competitors moving when nothing changed.
            # Sent via extra_body: anthropic SDK 1.x (pinned in requirements.txt)
            # dropped the `temperature` keyword and raises on it, failing every
            # batch. The API itself still reads the field for this model
            # (checked 2026-11-06: a 0..1 range error on 7). SDK 2.x must not
            # be installed: its API version 2026-10-21 rejects temperature
            # outright (400, checked 2026-11-12).
            extra_body={"temperature": 0},
            system=_SYSTEM,
            messages=[{"role": "user", "content": prompt_text}],
        )
        raw = msg.content[0].text.strip()
        if raw.startswith("```"):
            raw = raw.split("\n", 1)[1].rsplit("```", 1)[0].strip()
        parsed = json.loads(raw)
        index_map = {i: it for i, it in enumerate(batch)}

        matched = set()
        for entry in parsed.get("results", []):
            original = index_map.get(entry.get("index"))
            if not original:
                continue
            matched.add(entry.get("index"))
            brands = [b.strip() for b in entry.get("brands", []) if b and b.strip()]
            result_map[(original["platform"], original["prompt"])] = brands

        missing = len(batch) - len(matched)
        if missing:
            print(f"[brand_extractor] Batch {batch_num}: {missing}/{len(batch)} items had no matching index in the model's response")
        return True

    except Exception as exc:
        print(f"[brand_extractor] Batch {batch_num} error: {exc}")
        return False


# A batch whose call fails (a rate limit, an overload) is tried once more after
# this pause, if there's time before `retry_until` (2026-11-23): otherwise its
# answers are saved with no brands, so their competitors are missing.
_RETRY_PAUSE_S = 10
_MIN_RETRY_WINDOW_S = 30


async def extract_brands(raw_responses: dict, retry_until: float | None = None) -> dict:
    """
    Args:
        raw_responses: {platform_name: {prompt_text: response_text}}
        retry_until: time.monotonic() deadline for retrying failed batches; None = no retry.

    Returns:
        {(platform_name, prompt_text): [brand_name, ...]} -- ranked brand names per response.
        Missing/failed entries are simply absent from the returned dict.
    """
    items = []
    for platform, prompt_map in raw_responses.items():
        for prompt_text, response_text in prompt_map.items():
            if response_text and response_text.strip():
                items.append({
                    "platform": platform,
                    "prompt": prompt_text,
                    "response": response_text,
                })

    result_map: dict = {}
    if not items:
        return result_map

    batches = [items[i : i + BATCH_SIZE] for i in range(0, len(items), BATCH_SIZE)]
    ok = await asyncio.gather(*(
        _run_batch(batch, result_map, i + 1) for i, batch in enumerate(batches)
    ))

    failed = [i for i, good in enumerate(ok) if not good]
    if failed and retry_until is not None:
        window = retry_until - time.monotonic() - _RETRY_PAUSE_S
        if window >= _MIN_RETRY_WINDOW_S:
            await asyncio.sleep(_RETRY_PAUSE_S)
            # A batch writes result_map only after its call returns, with no await in
            # between, so one cut off at the deadline leaves nothing half-written.
            tasks = [asyncio.ensure_future(_run_batch(batches[i], result_map, i + 1)) for i in failed]
            done, pending = await asyncio.wait(tasks, timeout=window)
            for task in pending:
                task.cancel()
            recovered = sum(1 for t in done if t.exception() is None and t.result())
            print(f"[brand_extractor] retried {len(failed)} failed batches, {recovered} recovered")
        else:
            print(f"[brand_extractor] {len(failed)} failed batches, no time left to retry them")

    return result_map
