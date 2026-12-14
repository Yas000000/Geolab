-- Google's page-1 regular results for each Google & Bing check's Google search.
ALTER TABLE "SerpAnswer" ADD COLUMN "organic" JSONB,
ADD COLUMN "organicRank" INTEGER;
