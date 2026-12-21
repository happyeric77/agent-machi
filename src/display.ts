// One display-name fallback for every surface. The bridge computes
// display_name (name, project folder, agent kind, pane id). Historical
// /log entries can predate that field, so the old chain remains here only
// as a compatibility fallback.
export interface DisplayNameSource {
  display_name?: string | null;
  name?: string | null;
  terminal_title_stripped?: string | null;
  pane_id: string;
}

export function resolveDisplayName(row: DisplayNameSource): string {
  return row.display_name || row.name || row.terminal_title_stripped || row.pane_id;
}

export function truncateLabel(
  text: string,
  maxWidth: number,
  measure: (text: string) => number,
): string {
  if (measure(text) <= maxWidth) return text;
  let end = text.length;
  while (end > 0 && measure(`${text.slice(0, end).trimEnd()}…`) > maxWidth) end -= 1;
  return end > 0 ? `${text.slice(0, end).trimEnd()}…` : "…";
}
