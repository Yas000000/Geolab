// Kept out of sortable-table.tsx: that file is a client component, so its exports can't be
// called from server pages.

/**
 * The scroll box around a table (a `card`): sideways scrolling on small screens; on wide ones it
 * lets sticky headers follow the window. With nothing clipping it there, the header's corner
 * cells take the card's rounded corners themselves. A `wide` table (Prompt Rankings and Backlink
 * Targets with AI Overview and Copilot, 2026-12-15) only fits from 1536px, so it scrolls in its
 * card below that instead of pushing the page sideways. `relative` keeps the change chips'
 * screen-reader text (absolutely placed) inside the scrolling card: without it that text widened
 * the page whenever a table was wider than its card.
 */
export const tableBox = (sticky: boolean, wide = false) =>
  `card relative ${
    !sticky
      ? "overflow-x-auto"
      : wide
        ? "overflow-x-auto 2xl:overflow-visible 2xl:[&>table>thead>tr>th:first-child]:rounded-tl-xl 2xl:[&>table>thead>tr>th:last-child]:rounded-tr-xl"
        : "overflow-x-auto xl:overflow-visible [&>table>thead>tr>th:first-child]:rounded-tl-xl [&>table>thead>tr>th:last-child]:rounded-tr-xl"
  }`;
