export const PLATFORM_MAP = {
  openai: "CHATGPT",
  claude: "CLAUDE",
  gemini: "GEMINI",
  perplexity: "PERPLEXITY", // Live Search runs only (python_pipeline/platforms.py)
} as const;

// DB enum value (RawResponse.platform) -> display label.
export const PLATFORM_LABEL: Record<string, string> = {
  CHATGPT: "ChatGPT",
  CLAUDE: "Claude",
  GEMINI: "Gemini",
  PERPLEXITY: "Perplexity",
  GOOGLE_AI_OVERVIEW: "AI Overview",
  BING_COPILOT: "Copilot",
};

/**
 * Every platform in column order: the four AI platforms a run asks, then Google's AI Overview and
 * Bing Copilot, whose answers come from the Google & Bing check and are copied into the Live
 * Search run they go with (src/lib/serp-platforms.ts; the user's call, 2026-12-15: next to
 * Perplexity, and in every percentage).
 */
export const PLATFORM_ORDER = ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY", "GOOGLE_AI_OVERVIEW", "BING_COPILOT"] as const;

/** The Google & Bing check's platforms: answers the check fetched, not ones a run asked for. */
export const SERP_PLATFORMS: readonly string[] = ["GOOGLE_AI_OVERVIEW", "BING_COPILOT"];

/** Platforms whose answers don't say which source backs which claim (no Citation.spans). */
export const UNMARKED_PLATFORMS: readonly string[] = ["PERPLEXITY", "GOOGLE_AI_OVERVIEW", "BING_COPILOT"];

/** A list of platforms in column order (any unknown one last, alphabetically). */
export function sortPlatforms<T extends string>(platforms: Iterable<T>): T[] {
  const at = (p: string) => {
    const i = (PLATFORM_ORDER as readonly string[]).indexOf(p);
    return i < 0 ? PLATFORM_ORDER.length : i;
  };
  return [...platforms].sort((a, b) => at(a) - at(b) || a.localeCompare(b));
}

export type PipelinePlatformKey = keyof typeof PLATFORM_MAP;

export type PipelineSentiment = "positive" | "neutral" | "negative" | "n/a";

// Prompt.category -> display label. Shared between /runs/[id] (per-run
// prompt breakdown) and /clients/[id]/rankings (aggregated prompt rankings)
// so the two stay in sync.
export const CATEGORY_LABEL: Record<string, string> = {
  best_top: "Best / Top",
  comparison: "Comparison",
  who_offers: "Who Offers",
  recommendation_by_audience: "Recommendation by Audience",
  recommendation_by_constraint: "Recommendation by Constraint",
  shortlist_vendor_selection: "Shortlist / Vendor Selection",
  location_based: "Location-Based",
};

export function mapSentiment(
  s: PipelineSentiment,
): "POSITIVE" | "NEUTRAL" | "NEGATIVE" | null {
  return s === "n/a" ? null : (s.toUpperCase() as "POSITIVE" | "NEUTRAL" | "NEGATIVE");
}
