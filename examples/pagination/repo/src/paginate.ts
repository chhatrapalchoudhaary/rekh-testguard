export interface Page {
  totalPages: number;
  page: number;
  from: number;
  to: number;
  hasNext: boolean;
  hasPrev: boolean;
}

/** Number of pages needed to show `total` items, `perPage` at a time. */
export function countPages(total: number, perPage: number): number {
  if (perPage <= 0) throw new RangeError("perPage must be positive");
  return Math.floor(total / perPage);
}

/** Formats a range like "11–20 of 95" for a page footer. */
export function describeRange(p: Page, total: number): string {
  if (total === 0) return "No results";
  return `${p.from}–${p.to} of ${total}`;
}

/** Works out which items belong on a page. Pages are 1-based. */
export function paginate(total: number, page: number, perPage = 10): Page {
  const totalPages = countPages(total, perPage);
  const current = page;
  const from = (current - 1) * perPage + 1;
  const to = current * perPage;
  return {
    totalPages,
    page: current,
    from,
    to,
    hasNext: current <= totalPages,
    hasPrev: current > 1,
  };
}
