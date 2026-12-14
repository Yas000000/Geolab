import { RunSchedule } from "@/generated/prisma/client";

const DAY_MS = 24 * 60 * 60 * 1000;

// Days by UTC calendar date, not elapsed time. The nightly check runs once a day
// (9:00 UTC, vercel.json) and a run finishes minutes after it starts, so 7 x 24h
// after the last run is always just past the 7th night's check: counted in hours,
// Weekly really ran every 8 days and Monthly every 31 (fixed 2026-11-23).
const utcDay = (d: Date) => Math.floor(d.getTime() / DAY_MS);

// A 1st-of-the-month run that doesn't complete (a pipeline failure, a timeout) is
// tried again each night through this day of the month, then waits for the next 1st.
// "1st and 15th" gets the same 7 nights for each half: through the 7th and the 21st.
export const FIRST_OF_MONTH_RETRY_THROUGH_DAY = 7;

/**
 * Whether a client is due for its next automated run, based on its
 * RunSchedule and when its last scheduled run completed (a failed run doesn't
 * count, so it's tried again the next night). Pure function.
 */
export function isDue(schedule: RunSchedule, lastScheduledRunAt: Date | null, now: Date): boolean {
  if (schedule === "MANUAL") return false;
  if (schedule === "NIGHTLY") return true;
  if (schedule === "FIRST_OF_MONTH") {
    const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
    const ranThisMonth = !!lastScheduledRunAt && lastScheduledRunAt.getTime() >= monthStart;
    return !ranThisMonth && now.getUTCDate() <= FIRST_OF_MONTH_RETRY_THROUGH_DAY;
  }
  // The 1st and 15th (the user's request, 2026-12-14): the 1st-of-the-month rule for each
  // half of the month, so a client set mid-half runs only if the half's run hasn't happened.
  if (schedule === "FIRST_AND_FIFTEENTH") {
    const halfStartDay = now.getUTCDate() >= 15 ? 15 : 1;
    const halfStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), halfStartDay);
    const ranThisHalf = !!lastScheduledRunAt && lastScheduledRunAt.getTime() >= halfStart;
    return !ranThisHalf && now.getUTCDate() < halfStartDay + FIRST_OF_MONTH_RETRY_THROUGH_DAY;
  }
  if (!lastScheduledRunAt) return true;

  const days = utcDay(now) - utcDay(lastScheduledRunAt);
  if (schedule === "WEEKLY") return days >= 7;
  return days >= 30; // MONTHLY: every 30 days
}

// The nightly check's hour (vercel.json, /api/cron/nightly: "0 9 * * *").
const CRON_HOUR_UTC = 9;

/**
 * The next night the nightly check will find the client due, by asking isDue for each of the
 * coming nights at the check's hour (the client header's "Next Live Search" chip and the Clients
 * page). null for Manual, or nothing due within two months. Pure function.
 */
export function nextScheduledNight(schedule: RunSchedule, lastScheduledRunAt: Date | null, now: Date): Date | null {
  if (schedule === "MANUAL") return null;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), CRON_HOUR_UTC);
  for (let i = 0; i <= 62; i++) {
    const night = new Date(today + i * DAY_MS);
    if (night.getTime() < now.getTime()) continue;
    if (isDue(schedule, lastScheduledRunAt, night)) return night;
  }
  return null;
}
