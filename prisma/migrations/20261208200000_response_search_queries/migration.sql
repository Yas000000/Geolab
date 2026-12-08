-- The web searches each Live Search answer ran (the AI Searches tab). New nullable
-- column; every existing answer stays null ("not recorded"), nothing else changes.

-- AlterTable
ALTER TABLE "RawResponse" ADD COLUMN     "searchQueries" JSONB;
