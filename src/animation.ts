import {
  BEACH_HEIGHT,
  COLS,
  HOUSE_GAP_X,
  HOUSE_HEIGHT,
  HOUSE_MARGIN_X,
  HOUSE_WIDTH,
  PLAZA_HEIGHT,
  ROW_GAP,
  WORLD_WIDTH,
  gridBottom,
  type AgentStatus,
  type PlacedResident,
  type ResortLayout,
  type SpriteName,
} from "./resort.ts";

export interface Point {
  x: number;
  y: number;
}

export const ANIMATION_FPS = 15;
export const FRAME_INTERVAL_MS = 1000 / ANIMATION_FPS;
export const WALK_SPEED = 900;
export const WALK_STRIDE = WALK_SPEED / ANIMATION_FPS;
export const FADE_SECONDS = 0.35;
export const WAVE_SPEED = 48;
export const SWIM_BOB_AMPLITUDE = 3;
export const SWAY_AMPLITUDE = 2;

export interface RouteSpace {
  villaBottom: number;
  plazaY: number;
  beachTop: number;
  centerX: number;
}

export function routeSpace(rows: number): RouteSpace {
  const villaBottom = gridBottom(rows);
  return {
    villaBottom,
    plazaY: villaBottom + 0.88 * PLAZA_HEIGHT,
    beachTop: villaBottom + PLAZA_HEIGHT,
    centerX: WORLD_WIDTH / 2,
  };
}

function gapLaneX(gap: number): number {
  return HOUSE_MARGIN_X + (gap + 1) * HOUSE_WIDTH + (gap + 0.5) * HOUSE_GAP_X;
}

export function laneForColumn(col: number): number {
  return gapLaneX(col === 0 ? 0 : col - 1);
}

function nearestLaneX(x: number): number {
  let best = gapLaneX(0);
  let distance = Math.abs(x - best);
  for (let gap = 1; gap < COLS - 1; gap += 1) {
    const lane = gapLaneX(gap);
    const next = Math.abs(x - lane);
    if (next < distance - 1e-6) {
      best = lane;
      distance = next;
    }
  }
  return best;
}

function push(points: Point[], x: number, y: number): void {
  const last = points[points.length - 1];
  if (last && Math.abs(last.x - x) < 0.01 && Math.abs(last.y - y) < 0.01) return;
  points.push({ x, y });
}

function horizontalLaneY(y: number, rows: number, villaBottom: number): number {
  let best = villaBottom;
  let distance = Math.abs(y - best);
  for (let k = 0; k < rows - 1; k += 1) {
    const lane = villaBottom - HOUSE_HEIGHT - k * (HOUSE_HEIGHT + ROW_GAP) - ROW_GAP / 2;
    const next = Math.abs(y - lane);
    if (next < distance - 1e-6) {
      best = lane;
      distance = next;
    }
  }
  return best;
}

function tileIndexAt(point: Point, layout: ResortLayout): number | undefined {
  const index = layout.cells.findIndex(
    (cell) =>
      point.x > cell.x && point.x < cell.x + HOUSE_WIDTH &&
      point.y > cell.y && point.y < cell.y + HOUSE_HEIGHT,
  );
  return index < 0 ? undefined : index;
}

function tileAt(point: Point, layout: ResortLayout): ResortLayout["cells"][number] | undefined {
  const index = tileIndexAt(point, layout);
  return index === undefined ? undefined : layout.cells[index];
}

function escapeToPlaza(
  from: Point,
  layout: ResortLayout,
  space: RouteSpace,
  allowedSourceCell: number | null | undefined,
): { points: Point[]; startX: number } | null {
  const points: Point[] = [];
  if (from.y < space.villaBottom) {
    let current = from;
    const cellIndex = tileIndexAt(from, layout);
    if (cellIndex !== undefined) {
      if (allowedSourceCell !== undefined && cellIndex !== allowedSourceCell) return null;
      const cell = layout.cells[cellIndex];
      current = { x: cell.x + HOUSE_WIDTH / 2, y: cell.y + HOUSE_HEIGHT };
      push(points, current.x, current.y);
    }
    const laneX = nearestLaneX(current.x);
    if (Math.abs(current.x - laneX) < 0.01) {
      push(points, laneX, space.villaBottom);
    } else {
      const laneY = horizontalLaneY(current.y, layout.rows, space.villaBottom);
      if (Math.abs(current.y - laneY) > 0.01) push(points, current.x, laneY);
      push(points, laneX, laneY);
      push(points, laneX, space.villaBottom);
    }
    push(points, laneX, space.plazaY);
    return { points, startX: laneX };
  }
  if (from.y <= space.beachTop) {
    push(points, from.x, space.plazaY);
    return { points, startX: from.x };
  }
  push(points, from.x, space.beachTop);
  push(points, space.centerX, space.beachTop);
  push(points, space.centerX, space.plazaY);
  return { points, startX: space.centerX };
}

function appendDestination(
  points: Point[],
  dest: PlacedResident,
  layout: ResortLayout,
  space: RouteSpace,
): boolean {
  if (dest.status === "blocked") {
    push(points, dest.x, space.plazaY);
    push(points, dest.x, dest.y);
    return true;
  }
  if (dest.status === "done") {
    push(points, space.centerX, space.plazaY);
    push(points, space.centerX, space.beachTop);
    push(points, dest.x, space.beachTop);
    push(points, dest.x, dest.y);
    return true;
  }
  if (!Number.isInteger(dest.cellIndex) || dest.cellIndex < 0 || dest.cellIndex >= layout.cells.length) {
    return false;
  }
  const cell = layout.cells[dest.cellIndex];
  const laneX = laneForColumn(cell.col);
  const doorX = cell.x + HOUSE_WIDTH / 2;
  const doorY = cell.y + HOUSE_HEIGHT;
  const laneY = cell.row === 0 ? space.villaBottom : doorY + ROW_GAP / 2;
  push(points, laneX, space.plazaY);
  push(points, laneX, laneY);
  push(points, doorX, laneY);
  push(points, doorX, doorY);
  push(points, dest.x, dest.y);
  return true;
}

/**
 * Fixed-node polyline from `from` to a placed destination. Returns null when
 * the destination has no usable route node (caller fades in at the target).
 */
export function buildRoute(
  from: Point,
  dest: PlacedResident,
  layout: ResortLayout,
  allowedSourceCell?: number | null,
): Point[] | null {
  if (![from.x, from.y, dest.x, dest.y].every(Number.isFinite)) return null;
  const space = routeSpace(layout.rows);
  const destCell =
    dest.status !== "blocked" && dest.status !== "done" &&
    Number.isInteger(dest.cellIndex) && dest.cellIndex >= 0 && dest.cellIndex < layout.cells.length
      ? layout.cells[dest.cellIndex]
      : undefined;
  if (dest.status !== "blocked" && dest.status !== "done" && !destCell) return null;
  if (destCell && tileAt(from, layout) === destCell) {
    const door = { x: destCell.x + HOUSE_WIDTH / 2, y: destCell.y + HOUSE_HEIGHT };
    const points: Point[] = [];
    if (Math.abs(from.x - door.x) > 0.01 || Math.abs(from.y - door.y) > 0.01) {
      push(points, door.x, door.y);
    }
    push(points, dest.x, dest.y);
    return points;
  }
  const escaped = escapeToPlaza(from, layout, space, allowedSourceCell);
  if (!escaped) return null;
  const points = escaped.points;
  if (!appendDestination(points, dest, layout, space)) return null;
  const cleaned: Point[] = [];
  let previous = from;
  for (const point of points) {
    if (Math.abs(point.x - previous.x) < 0.01 && Math.abs(point.y - previous.y) < 0.01) continue;
    cleaned.push(point);
    previous = point;
  }
  return cleaned;
}

export interface ResidentMotion {
  placed: PlacedResident;
  x: number;
  y: number;
  route: Point[];
  next: number;
  walking: boolean;
  departed: boolean;
  departureSprite: SpriteName;
  distance: number;
  alpha: number;
}

export function createMotion(placed: PlacedResident): ResidentMotion {
  return {
    placed,
    x: placed.x,
    y: placed.y,
    route: [],
    next: 0,
    walking: false,
    departed: false,
    departureSprite: placed.sprite,
    distance: 0,
    alpha: 0,
  };
}

export function residentSprite(resident: PlacedResident, motion: ResidentMotion): SpriteName {
  if (!motion.walking) return resident.sprite;
  if (!motion.departed) return motion.departureSprite;
  return "walking";
}

function samePlacement(a: PlacedResident, b: PlacedResident): boolean {
  return (
    a.paneId === b.paneId && a.plot === b.plot && a.status === b.status &&
    a.sprite === b.sprite && a.roof === b.roof && a.cellIndex === b.cellIndex &&
    a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
  );
}

export function retargetMotion(
  motion: ResidentMotion,
  dest: PlacedResident,
  layout: ResortLayout,
): void {
  const wasWalking = motion.walking;
  const previousSprite = motion.placed.sprite;
  const currentPoint = { x: motion.x, y: motion.y };
  const sourceCell = tileIndexAt(currentPoint, layout);
  const allowedSourceCell = sourceCell === undefined
    ? undefined
    : motion.placed.cellIndex === sourceCell ? sourceCell : null;
  const route = buildRoute(currentPoint, dest, layout, allowedSourceCell);
  motion.placed = dest;
  if (!route) {
    motion.route = [];
    motion.next = 0;
    motion.walking = false;
    motion.departed = false;
    motion.departureSprite = dest.sprite;
    motion.distance = 0;
    motion.alpha = 0;
    motion.x = dest.x;
    motion.y = dest.y;
    return;
  }
  motion.route = route;
  motion.next = 0;
  motion.walking = route.length > 0;
  motion.departed = wasWalking;
  motion.departureSprite = previousSprite;
  if (!motion.walking) {
    motion.departed = false;
    motion.departureSprite = dest.sprite;
    motion.x = dest.x;
    motion.y = dest.y;
  }
}

const routeGeometry = new WeakMap<Map<string, ResidentMotion>, string>();

function layoutGeometryKey(layout: ResortLayout): string {
  return `${layout.rows}:${layout.width}:${layout.height}:${layout.cells.length}`;
}

export function syncMotions(
  motions: Map<string, ResidentMotion>,
  layout: ResortLayout,
): void {
  const geometryKey = layoutGeometryKey(layout);
  const geometryChanged = routeGeometry.get(motions) !== geometryKey;
  routeGeometry.set(motions, geometryKey);
  const seen = new Set<string>();
  for (const dest of layout.residents) {
    seen.add(dest.paneId);
    const motion = motions.get(dest.paneId);
    if (!motion) {
      motions.set(dest.paneId, createMotion(dest));
    } else if (!samePlacement(motion.placed, dest) || (geometryChanged && motion.walking)) {
      retargetMotion(motion, dest, layout);
    }
  }
  for (const paneId of [...motions.keys()]) {
    if (!seen.has(paneId)) motions.delete(paneId);
  }
}

export function advanceMotion(motion: ResidentMotion, dt: number): void {
  if (dt <= 0) return;
  if (motion.alpha < 1) motion.alpha = Math.min(1, motion.alpha + dt / FADE_SECONDS);
  if (!motion.walking) return;
  let remaining = WALK_SPEED * dt;
  while (remaining > 0 && motion.next < motion.route.length) {
    const target = motion.route[motion.next];
    const dx = target.x - motion.x;
    const dy = target.y - motion.y;
    const distance = Math.hypot(dx, dy);
    if (distance <= 1e-6) {
      motion.next += 1;
      continue;
    }
    const step = Math.min(remaining, distance);
    motion.x += (dx / distance) * step;
    motion.y += (dy / distance) * step;
    motion.distance += step;
    motion.departed = true;
    remaining -= step;
    if (step >= distance - 1e-6) {
      motion.x = target.x;
      motion.y = target.y;
      motion.next += 1;
    }
  }
  if (motion.next >= motion.route.length) {
    motion.route = [];
    motion.next = 0;
    motion.walking = false;
    motion.departed = false;
    motion.x = motion.placed.x;
    motion.y = motion.placed.y;
  }
}

export interface ResidentPose {
  dx: number;
  dy: number;
  rotation: number;
  flip: number;
  alpha: number;
}

export function residentPhase(paneId: string): number {
  let hash = 0;
  for (let i = 0; i < paneId.length; i += 1) {
    hash = (hash * 31 + paneId.charCodeAt(i)) >>> 0;
  }
  return ((hash % 1000) / 1000) * Math.PI * 2;
}

export function walkFrame(distance: number): number {
  return Math.floor(distance / WALK_STRIDE) % 2;
}

export function residentPose(
  status: AgentStatus,
  time: number,
  phase: number,
  motion: ResidentMotion,
): ResidentPose {
  const alpha = motion.alpha;
  if (motion.walking) {
    const stride = Math.floor(motion.distance / WALK_STRIDE);
    const frame = stride % 2;
    const direction = Math.floor(stride / 2) % 2 === 0 ? 1 : -1;
    return {
      dx: frame ? direction * 2 : 0,
      dy: frame ? -3 : 0,
      rotation: 0,
      flip: 1,
      alpha,
    };
  }
  const pose = status === "unknown" ? "idle" : status;
  if (pose === "done") {
    return {
      dx: 0,
      dy: Math.sin(time * 2.4 + phase) * SWIM_BOB_AMPLITUDE,
      rotation: 0,
      flip: 1,
      alpha,
    };
  }
  if (pose === "idle") {
    const sway = Math.sin(time * 1.6 + phase);
    return {
      dx: sway * SWAY_AMPLITUDE,
      dy: 0,
      rotation: sway * 0.03,
      flip: 1,
      alpha,
    };
  }
  return { dx: 0, dy: 0, rotation: 0, flip: 1, alpha };
}

export function shouldAdvanceFrame(lastFrameMs: number, nowMs: number): boolean {
  return nowMs - lastFrameMs >= FRAME_INTERVAL_MS;
}
