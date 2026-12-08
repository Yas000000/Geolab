// Kept out of sortable-table.tsx: that file is a client component, so its exports can't be
// called from server pages.

/**
 * The scroll box around a table (a `card`): sideways scrolling on small screens; on wide ones it
 * lets sticky headers follow the window. With nothing clipping it there, the header's corner
 * cells take the card's rounded corners themselves.
 */
export const tableBox = (sticky: boolean) =>
  `card ${
    sticky
      ? "overflow-x-auto xl:overflow-visible [&>table>thead>tr>th:first-child]:rounded-tl-xl [&>table>thead>tr>th:last-child]:rounded-tr-xl"
      : "overflow-x-auto"
  }`;
