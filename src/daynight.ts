import type { LayoutCell } from "./resort.ts";

// Local viewer time drives the cycle. 05:00-07:00 dawn, 18:00-20:00 dusk,
// 20:00-05:00 full night, 07:00-18:00 full day.
function smoothstep(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

export function nightAmount(date: Date): number {
  const hour =
    date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
  if (hour >= 20 || hour < 5) return 1;
  if (hour >= 18) return smoothstep((hour - 18) / 2);
  if (hour < 7) return 1 - smoothstep((hour - 5) / 2);
  return 0;
}

export function nightTintAlpha(night: number): number {
  return Math.max(0, Math.min(1, night)) * 0.55;
}

export interface LampPoint {
  x: number;
  y: number;
}

export function lampPoints(cells: LayoutCell[]): LampPoint[] {
  return cells.map((cell) => ({
    x: cell.x + cell.width * 0.24,
    y: cell.y + cell.height * 0.46,
  }));
}
