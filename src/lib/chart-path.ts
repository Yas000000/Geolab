/**
 * SVG paths for the portal's line charts (the user's request, 2026-12-08, item 4: smoother
 * lines). A monotone curve (Fritsch-Carlson): it passes through every real point and never
 * bulges above or below its neighbours, so it can't show a peak or a dip that wasn't measured.
 * The dots on the real points stay, so it's always clear where the measurements are.
 */

export interface XY {
  x: number;
  y: number;
}

/** The curve through `pts` (in x order), as an SVG path starting with "M". */
export function smoothPath(pts: XY[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  if (pts.length === 2) return `M ${pts[0].x} ${pts[0].y} L ${pts[1].x} ${pts[1].y}`;

  const n = pts.length;
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1].x - pts[i].x;
    slope[i] = dx[i] === 0 ? 0 : (pts[i + 1].y - pts[i].y) / dx[i];
  }
  // Tangent at each point: zero at a peak or dip, else a weighted mean of the slopes either side.
  const t: number[] = new Array(n);
  t[0] = slope[0];
  t[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) t[i] = 0;
    else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      t[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]);
    }
  }

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C ${pts[i].x + h} ${pts[i].y + t[i] * h} ${pts[i + 1].x - h} ${pts[i + 1].y - t[i + 1] * h} ${pts[i + 1].x} ${pts[i + 1].y}`;
  }
  return d;
}

/** The area under the curve down to `baseY`, for a fill. */
export function smoothArea(pts: XY[], baseY: number): string {
  if (pts.length < 2) return "";
  return `${smoothPath(pts)} L ${pts[pts.length - 1].x} ${baseY} L ${pts[0].x} ${baseY} Z`;
}

/** A line with gaps (null = no value): a smooth piece per run of values. */
export function smoothSegments(pts: (XY | null)[]): string {
  const parts: string[] = [];
  let run: XY[] = [];
  const flush = () => {
    if (run.length) parts.push(smoothPath(run));
    run = [];
  };
  for (const p of pts) {
    if (p) run.push(p);
    else flush();
  }
  flush();
  return parts.join(" ");
}
