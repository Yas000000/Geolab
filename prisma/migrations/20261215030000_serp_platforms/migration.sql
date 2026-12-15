-- AI Overview and Copilot answers count as platforms (2026-12-15): copied into the Live Search
-- run they go with (Run.serpCheckId), with the parser's sentiment and excerpt kept on SerpAnswer.
ALTER TYPE "Platform" ADD VALUE 'GOOGLE_AI_OVERVIEW';
ALTER TYPE "Platform" ADD VALUE 'BING_COPILOT';

ALTER TABLE "SerpAnswer" ADD COLUMN "sentiment" "Sentiment",
ADD COLUMN "excerpt" TEXT;

ALTER TABLE "Run" ADD COLUMN "serpCheckId" TEXT;

CREATE INDEX "Run_serpCheckId_idx" ON "Run"("serpCheckId");

ALTER TABLE "Run" ADD CONSTRAINT "Run_serpCheckId_fkey" FOREIGN KEY ("serpCheckId") REFERENCES "SerpCheck"("id") ON DELETE SET NULL ON UPDATE CASCADE;
