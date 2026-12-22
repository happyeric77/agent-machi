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

export interface LabelBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

function overlaps(a: LabelBox, b: LabelBox): boolean {
  return (
    a.left < b.left + b.width &&
    b.left < a.left + a.width &&
    a.top < b.top + b.height &&
    b.top < a.top + a.height
  );
}

export function placeLabel(
  desired: LabelBox,
  scene: { width: number; height: number },
  placed: LabelBox[],
): LabelBox {
  const clamp = (left: number, top: number): LabelBox => ({
    left: Math.min(Math.max(left, 2), Math.max(2, scene.width - desired.width - 2)),
    top: Math.min(Math.max(top, 2), Math.max(2, scene.height - desired.height - 2)),
    width: desired.width,
    height: desired.height,
  });
  const base = clamp(desired.left, desired.top);
  if (!placed.some((box) => overlaps(base, box))) return base;
  const step = desired.height + 2;
  for (let i = 1; i <= placed.length; i += 1) {
    for (const top of [base.top - step * i, base.top + step * i]) {
      const candidate = clamp(desired.left, top);
      if (!placed.some((box) => overlaps(candidate, box))) return candidate;
    }
  }
  return base;
}
