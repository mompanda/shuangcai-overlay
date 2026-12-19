export function visibleRows(rows, year, { start, end }, recent) {
  const eligible = rows.filter(row => (!year || row.issue.startsWith(year))
    && (!start || row.issue >= start) && (!end || row.issue <= end));
  // Explicit ranges are inclusive. Preview rows never use up a historical slot.
  if (start || end) return eligible;
  const first = eligible.filter(row => !row.future).at(-recent);
  return first ? eligible.filter(row => row.issue >= first.issue) : eligible;
}

export function visibleWindow(total, top, rowHeight) {
  const first = Math.max(0, Math.floor(top / rowHeight) - 12);
  return { first, last: Math.min(total, first + 60) };
}
