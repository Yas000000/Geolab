import { Sparkles } from "lucide-react";
import { PlatformLogo } from "@/components/platform-logos";

/**
 * The picture on the sign-in page's red panel (the user's request, 2026-12-21: "branding and
 * some imagery"): the six AI platforms the portal checks, around the client in the middle, and
 * a small "visibility over time" card with a line that climbs with two dips, like the guide's
 * example. Decoration only (aria-hidden), no figures. The marks drift gently; still when the
 * computer is set to reduce motion.
 */
const NODES = ["CHATGPT", "CLAUDE", "GEMINI", "PERPLEXITY", "GOOGLE_AI_OVERVIEW", "BING_COPILOT"];
const RADIUS = 38; // % of the picture, from its center

// Starting 30 degrees off the top leaves the bottom of the ring free for the card.
function spot(i: number) {
  const angle = ((-60 + i * 60) * Math.PI) / 180;
  return { x: 50 + RADIUS * Math.cos(angle), y: 50 + RADIUS * Math.sin(angle) };
}

export function LoginArt() {
  return (
    <div aria-hidden="true" className="relative mx-auto aspect-square w-full max-w-[22rem] mb-20">
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
        <circle cx="50" cy="50" r="49" fill="none" stroke="white" strokeOpacity="0.12" strokeWidth="0.3" />
        <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="white" strokeOpacity="0.3" strokeWidth="0.3" strokeDasharray="1 1.6" />
        <circle cx="50" cy="50" r="24" fill="white" fillOpacity="0.07" />
        {NODES.map((p, i) => {
          const { x, y } = spot(i);
          return (
            <line key={p} x1="50" y1="50" x2={x} y2={y} stroke="white" strokeOpacity="0.4" strokeWidth="0.35" strokeDasharray="0.9 1.3" />
          );
        })}
      </svg>

      <div className="absolute left-1/2 top-1/2 flex h-[26%] w-[26%] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-white text-brand shadow-[0_0_0_10px_rgb(255_255_255/0.14),0_0_0_22px_rgb(255_255_255/0.07),0_20px_40px_-12px_rgb(0_0_0/0.35)]">
        <Sparkles className="h-[42%] w-[42%]" strokeWidth={2} />
      </div>

      {NODES.map((p, i) => {
        const { x, y } = spot(i);
        return (
          <div key={p} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${x}%`, top: `${y}%` }}>
            <div
              className="drift flex h-14 w-14 items-center justify-center rounded-2xl bg-white text-zinc-900 shadow-[0_14px_30px_-10px_rgb(0_0_0/0.4)]"
              style={{ animationDelay: `${i * -1.1}s` }}
            >
              <PlatformLogo platform={p} className="h-7 w-7" />
            </div>
          </div>
        );
      })}

      <div className="absolute left-1/2 top-[93%] w-[46%] min-w-40 -translate-x-1/2 rounded-xl bg-white p-3.5 shadow-[0_24px_48px_-16px_rgb(0_0_0/0.45)]">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">AI visibility</span>
          <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">▲ Rising</span>
        </div>
        <svg viewBox="0 0 120 44" className="mt-2 h-11 w-full">
          <defs>
            <linearGradient id="login-art-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ec1912" stopOpacity="0.22" />
              <stop offset="1" stopColor="#ec1912" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path
            d="M2 40 L14 38 L26 35 L38 30 L50 27 L58 33 L70 24 L82 18 L92 14 L100 19 L110 9 L118 5 L118 44 L2 44 Z"
            fill="url(#login-art-fill)"
            className="fade-in"
          />
          <path
            d="M2 40 L14 38 L26 35 L38 30 L50 27 L58 33 L70 24 L82 18 L92 14 L100 19 L110 9 L118 5"
            fill="none"
            stroke="#ec1912"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={1}
            className="draw-line"
          />
          <circle cx="118" cy="5" r="2.6" fill="#ec1912" />
        </svg>
      </div>
    </div>
  );
}
