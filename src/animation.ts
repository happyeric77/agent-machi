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
  spriteSize,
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
const motionPeers = new WeakMap<ResidentMotion, ResidentMotion[]>();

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
  const peers = [...motions.values()];
  for (const motion of peers) motionPeers.set(motion, peers);
}

function walkingSize(motion: ResidentMotion): { width: number; height: number } {
  const walk = spriteSize("walking");
  const height = motion.placed.height;
  return { width: walk.width * (height / walk.height), height };
}

function motionBox(motion: ResidentMotion): { width: number; height: number } {
  if (motion.walking) return walkingSize(motion);
  return { width: motion.placed.width, height: motion.placed.height };
}

const POSE_PAD_X = 2;
const POSE_PAD_Y = 3;

function backwardPenalty(motion: ResidentMotion, vx: number, vy: number): number {
  if (!motion.walking) return 0;
  const target = motion.route[motion.next];
  if (!target) return 0;
  const tx = target.x - motion.x;
  const ty = target.y - motion.y;
  const dot = vx * tx + vy * ty;
  return dot < -1e-6 ? 1 : 0;
}

function separatePair(a: ResidentMotion, b: ResidentMotion): boolean {
  const aSize = motionBox(a);
  const bSize = motionBox(b);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const overlapX = (aSize.width + bSize.width) / 2 + POSE_PAD_X * 2 - Math.abs(dx);
  const overlapY = (aSize.height + bSize.height) / 2 + POSE_PAD_Y * 2 - Math.abs(dy);
  if (overlapX <= 0 || overlapY <= 0) return false;
  const signX = dx === 0 ? 1 : Math.sign(dx);
  const signY = dy === 0 ? 1 : Math.sign(dy);
  const penaltyX = backwardPenalty(a, -signX, 0) + backwardPenalty(b, signX, 0);
  const penaltyY = backwardPenalty(a, 0, -signY) + backwardPenalty(b, 0, signY);
  const pushX = penaltyX !== penaltyY ? penaltyX < penaltyY : overlapX < overlapY;
  const amount = pushX ? overlapX : overlapY;
  const sign = pushX ? signX : signY;
  const ax = pushX ? -sign : 0;
  const ay = pushX ? 0 : -sign;
  if (a.walking && b.walking) {
    const half = amount / 2;
    a.x += ax * half;
    a.y += ay * half;
    b.x -= ax * half;
    b.y -= ay * half;
  } else if (a.walking) {
    a.x += ax * amount;
    a.y += ay * amount;
  } else {
    b.x -= ax * amount;
    b.y -= ay * amount;
  }
  return true;
}

function overlapsOther(
  motion: ResidentMotion, x: number, y: number, others: ResidentMotion[],
): boolean {
  const size = motionBox(motion);
  for (const other of others) {
    if (other === motion) continue;
    const otherSize = motionBox(other);
    if (
      Math.abs(x - other.x) < (size.width + otherSize.width) / 2 + POSE_PAD_X * 2 &&
      Math.abs(y - other.y) < (size.height + otherSize.height) / 2 + POSE_PAD_Y * 2
    ) return true;
  }
  return false;
}

function nearestFreeSpot(motion: ResidentMotion, others: ResidentMotion[]): void {
  const size = motionBox(motion);
  const startX = motion.x;
  const startY = motion.y;
  const step = 16;
  const minX = size.width / 2 + POSE_PAD_X;
  const maxX = WORLD_WIDTH - minX;
  for (let ring = 1; ring <= 250; ring += 1) {
    let best: Point | null = null;
    let bestDistance = Infinity;
    for (let dy = -ring; dy <= ring; dy += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
        const x = Math.min(maxX, Math.max(minX, startX + dx * step));
        const y = startY + dy * step;
        if (overlapsOther(motion, x, y, others)) continue;
        const distance = (x - startX) * (x - startX) + (y - startY) * (y - startY);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = { x, y };
        }
      }
    }
    if (best) {
      motion.x = best.x;
      motion.y = best.y;
      return;
    }
  }
}

function separateList(list: ResidentMotion[]): void {
  const maxPasses = Math.max(8, list.length * 2);
  for (let pass = 0; pass < maxPasses; pass += 1) {
    let moved = false;
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const a = list[i];
        const b = list[j];
        if (!a.walking && !b.walking) continue;
        if (separatePair(a, b)) moved = true;
      }
    }
    if (!moved) return;
  }
  for (const motion of list) {
    if (!motion.walking || !overlapsOther(motion, motion.x, motion.y, list)) continue;
    nearestFreeSpot(motion, list);
  }
}

export function separateMotions(motions: Map<string, ResidentMotion>): void {
  separateList([...motions.values()]);
}

function stepMotion(motion: ResidentMotion, dt: number): void {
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
    if (distance <= WALK_STRIDE / 2 && motion.next < motion.route.length - 1) {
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

export function advanceMotion(motion: ResidentMotion, dt: number): void {
  stepMotion(motion, dt);
  const peers = motionPeers.get(motion);
  if (dt > 0 && peers) separateList(peers);
}

export function advanceMotions(motions: Map<string, ResidentMotion>, dt: number): void {
  for (const motion of motions.values()) stepMotion(motion, dt);
  if (dt > 0) separateList([...motions.values()]);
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
