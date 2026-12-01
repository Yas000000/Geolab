import { JWT } from "google-auth-library";
import { google } from "googleapis";

// Google Sheets through a service account (the user's pick, 2026-12-01, over adding a
// Sheets permission to the portal's Google login or link-sharing the sheet): the robot
// account geo-portal-sheets@geo-reporting-portal.iam.gserviceaccount.com, which the user
// shares a sheet with as an Editor. Its JSON key lives only in the
// GOOGLE_SERVICE_ACCOUNT_KEY environment variable (Vercel + .env.local), never in the repo.
// Separate from src/lib/google-oauth.ts, which reads GA4 and Search Console as the user.

const SCOPE = "https://www.googleapis.com/auth/spreadsheets";

export function sheetsConfigured(): boolean {
  return !!process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
}

function sheetsClient() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;
  if (!raw) throw new Error("GOOGLE_SERVICE_ACCOUNT_KEY isn't set, so the portal can't reach Google Sheets.");
  const key = JSON.parse(raw) as { client_email: string; private_key: string };
  const auth = new JWT({ email: key.client_email, key: key.private_key, scopes: [SCOPE] });
  return google.sheets({ version: "v4", auth });
}

/** A range's cell values as text, row by row (trailing empty cells come back missing). */
export async function readRange(spreadsheetId: string, range: string): Promise<string[][]> {
  const res = await sheetsClient().spreadsheets.values.get({ spreadsheetId, range, valueRenderOption: "FORMATTED_VALUE" });
  return (res.data.values ?? []).map((row) => row.map((c) => (c == null ? "" : String(c))));
}

/** Writes each cell exactly as given (RAW: never read as a formula or date), all in one request. */
export async function writeCells(spreadsheetId: string, cells: { range: string; value: string }[]): Promise<number> {
  if (!cells.length) return 0;
  const res = await sheetsClient().spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: "RAW",
      data: cells.map((c) => ({ range: c.range, values: [[c.value]] })),
    },
  });
  return res.data.totalUpdatedCells ?? 0;
}
