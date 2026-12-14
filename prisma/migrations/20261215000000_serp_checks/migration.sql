-- Google & Bing checks (src/lib/serp-check.ts): two new tables and an enum. Nothing
-- existing changes.

-- CreateEnum
CREATE TYPE "SerpEngine" AS ENUM ('GOOGLE_AI_OVERVIEW', 'BING_COPILOT');

-- CreateTable
CREATE TABLE "SerpCheck" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "status" "RunStatus" NOT NULL DEFAULT 'RUNNING',
    "triggeredBy" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "searches" INTEGER,
    "error" TEXT,

    CONSTRAINT "SerpCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SerpAnswer" (
    "id" TEXT NOT NULL,
    "checkId" TEXT NOT NULL,
    "promptText" TEXT NOT NULL,
    "promptKey" TEXT NOT NULL,
    "locationId" TEXT,
    "engine" "SerpEngine" NOT NULL,
    "shown" BOOLEAN NOT NULL,
    "text" TEXT NOT NULL,
    "error" TEXT,
    "named" BOOLEAN NOT NULL DEFAULT false,
    "citedAt" INTEGER,
    "mentioned" BOOLEAN NOT NULL DEFAULT false,
    "rank" INTEGER,
    "brands" TEXT[],
    "sources" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SerpAnswer_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SerpCheck_clientId_startedAt_idx" ON "SerpCheck"("clientId", "startedAt");

-- CreateIndex
CREATE INDEX "SerpAnswer_checkId_idx" ON "SerpAnswer"("checkId");

-- CreateIndex
CREATE INDEX "SerpAnswer_locationId_idx" ON "SerpAnswer"("locationId");

-- AddForeignKey
ALTER TABLE "SerpCheck" ADD CONSTRAINT "SerpCheck_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SerpAnswer" ADD CONSTRAINT "SerpAnswer_checkId_fkey" FOREIGN KEY ("checkId") REFERENCES "SerpCheck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SerpAnswer" ADD CONSTRAINT "SerpAnswer_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "ClientLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
