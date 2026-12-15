import type { Response } from "undici";

/**
 * Reads the reply of a long Python call (api/run_pipeline.py, api/serp_check.py). Since
 * 2026-12-15 those reply at once and send a space every few seconds while they work, then the
 * JSON (python_pipeline/heartbeat.py), so the connection never sits idle long enough to be
 * dropped (MacuMira's Google & Bing check died at 340s that morning). JSON allows the leading
 * spaces. The status is already 200 when the work ends, so a failure comes in the body as
 * {"error": "..."}: thrown here, like a failed status.
 */
export async function pythonJson<T>(res: Response, name: string): Promise<T> {
  const data = (await res.json()) as unknown;
  if (data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string") {
    throw new Error(`${name} failed: ${(data as { error: string }).error}`);
  }
  return data as T;
}
