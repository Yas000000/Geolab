"""Keeps a long Python call's connection busy while it works (Live Search, the Google & Bing check).

Until 2026-12-15 these functions sent nothing until the whole job was done, so the connection
from the portal sat silent for minutes. MacuMira's Google & Bing check on 2026-12-15 ran past
about 5.7 minutes and the portal's call died at 340s with "fetch failed", though the function
itself finished: something on the way drops a connection that's been idle that long, the same
~340s drop seen with an HTTP/1.1 test in October.

So the reply starts at once and carries a space every HEARTBEAT_S seconds, then the JSON. Spaces
before JSON are still valid JSON, so the portal reads it as before. The status is 200 by the time
the work ends, so a failure comes back in the body as {"error": ...} (src/lib/python-reply.ts
turns that into an error on the portal's side).
"""

import asyncio
import json
import traceback
from typing import Awaitable, Callable

from fastapi import HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse

HEARTBEAT_S = 15


def _encode(data) -> bytes:
    """The same encoding FastAPI's own JSON replies use."""
    return json.dumps(data, ensure_ascii=False, allow_nan=False, separators=(",", ":")).encode("utf-8")


def json_with_heartbeat(work: Callable[[], Awaitable[dict]]) -> StreamingResponse:
    async def body():
        task = asyncio.ensure_future(work())
        try:
            yield b" "  # the reply starts now, not when the work is done
            while True:
                done, _ = await asyncio.wait({task}, timeout=HEARTBEAT_S)
                if done:
                    break
                yield b" "
            try:
                result = _encode(jsonable_encoder(task.result()))
            except HTTPException as e:
                result = _encode({"error": str(e.detail), "status": e.status_code})
            except Exception as e:
                traceback.print_exc()
                result = _encode({"error": f"{type(e).__name__}: {e}"})
            yield result
        finally:
            # The portal hung up (nobody left to read the result): stop spending searches and AI calls.
            if not task.done():
                task.cancel()

    return StreamingResponse(body(), media_type="application/json")
