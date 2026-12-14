-- "1st and 15th of every month" schedule (src/lib/due-clients.ts). Adds an enum
-- value only; nothing existing changes.

-- AlterEnum
ALTER TYPE "RunSchedule" ADD VALUE 'FIRST_AND_FIFTEENTH';
