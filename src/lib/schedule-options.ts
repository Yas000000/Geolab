// The Schedule dropdown's choices (client Settings and New Client), in order.
// Values are the RunSchedule enum (prisma/schema.prisma); src/lib/due-clients.ts
// decides when each is due. "Monthly" became "Every 30 days" when the calendar
// option arrived (2026-11-23), so the two can't be confused.
export const SCHEDULE_OPTIONS = [
  { value: "MANUAL", label: "Manual" },
  { value: "NIGHTLY", label: "Nightly" },
  { value: "WEEKLY", label: "Weekly" },
  { value: "MONTHLY", label: "Every 30 days" },
  { value: "FIRST_OF_MONTH", label: "1st of every month" },
  { value: "FIRST_AND_FIFTEENTH", label: "1st and 15th of every month" },
] as const;

export type ScheduleValue = (typeof SCHEDULE_OPTIONS)[number]["value"];

// Minutes between the starts of clients due the same night (src/app/api/cron/nightly/route.ts).
export const SCHEDULED_RUN_SPACING_MINUTES = 10;

// Minutes after the nightly check before the first client's run starts (2026-12-01). The
// nightly route runs the monthly AI crawler checks itself and can't run past its 5-minute
// maxDuration, so by then they're done: AKIC's Dec 1 run, started alongside 11 of them,
// failed saving its answers.
export const FIRST_SCHEDULED_RUN_DELAY_MINUTES = 5;

// Minutes after the night's last run starts before the team's summary email goes out (2026-12-14).
// A run ends within its 800-second maxDuration (13.3 minutes), so 20 minutes on, every run
// has finished, failed or been stopped by the platform.
export const ROUND_SUMMARY_AFTER_LAST_START_MINUTES = 20;

export const SCHEDULE_NOTE =
  `Scheduled runs start after 9:00 UTC. When several clients are due the same night, ` +
  `they start ${SCHEDULED_RUN_SPACING_MINUTES} minutes apart so the AI platforms aren't asked everything at once.`;
