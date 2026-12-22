export type AgentStatus = "idle" | "working" | "blocked" | "done" | "unknown";

export interface AgentRow {
  pane_id: string; name: string | null; display_name?: string | null;
  terminal_title_stripped?: string | null; agent: string | null;
  agent_status: AgentStatus; status_since: string; last_change_seq: number;
}

export interface BridgeEvent {
  source: string; pane_id: string; name: string | null; display_name?: string | null;
  terminal_title_stripped?: string | null; agent: string | null;
  status: AgentStatus; at: string;
}

export interface ResidentRecord extends AgentRow { plot: number; }
export interface Resident { paneId: string; plot: number; status: AgentStatus; row: ResidentRecord; }

export const WORLD_WIDTH = 1280;
export const HOUSE_WIDTH = 220;
export const HOUSE_HEIGHT = 162;
export const HOUSE_GAP_X = 34;
export const HOUSE_MARGIN_X = 22;
export const ROW_GAP = 20;
export const COLS = 5;
export const TOP_MARGIN = 5;
export const PLAZA_HEIGHT = (WORLD_WIDTH * 150) / 1024;
export const BEACH_HEIGHT = (WORLD_WIDTH * 186) / 1024;
export const BOTTOM_AREA = PLAZA_HEIGHT + BEACH_HEIGHT;

export function worldHeight(rows: number): number {
  return TOP_MARGIN + rows * HOUSE_HEIGHT + Math.max(0, rows - 1) * ROW_GAP + BOTTOM_AREA;
}
export function gridBottom(rows: number): number {
  return worldHeight(rows) - BOTTOM_AREA;
}
export const ROOF_COLORS = ["teal", "red", "yellow", "purple", "green"] as const;
export type RoofColor = (typeof ROOF_COLORS)[number];
export const ROOF_TINTS: Record<RoofColor, string> = {
  teal: "#1fa8a0",
  red: "#d34a42",
  yellow: "#e5b32e",
  purple: "#9257b8",
  green: "#4d9f57",
};
const GOLDEN_ANGLE = 137.50776405003785;
export function residentColor(paneId: string): string {
  let hash = 2166136261;
  for (let i = 0; i < paneId.length; i += 1) {
    hash ^= paneId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = ((hash >>> 0) * GOLDEN_ANGLE) % 360;
  return `hsl(${hue.toFixed(6)} 58% 52%)`;
}
export type SpriteName = "working" | "idle" | "blocked" | "done" | "unknown" | "walking";

const VISIBLE_SOFT_LIMIT = 24;
const BASE_SPRITE_HEIGHT = HOUSE_HEIGHT * 0.5;
const SPRITE_ASPECT: Record<SpriteName, number> = {
  working: 224 / 256, idle: 256 / 239, blocked: 211 / 256,
  done: 242 / 256, unknown: 256 / 239, walking: 211 / 256,
};

export function spriteSize(sprite: SpriteName): { width: number; height: number } {
  return { width: BASE_SPRITE_HEIGHT * SPRITE_ASPECT[sprite], height: BASE_SPRITE_HEIGHT };
}
const SLOT_DX = 48;
const BLOCKED_COLS = 25;
const BLOCKED_ANCHOR_Y = 0.88 * PLAZA_HEIGHT;
const BLOCKED_ROW_Y = 70;
const DONE_COLS = 25;
const DONE_ANCHOR_Y = 0.5 * BEACH_HEIGHT;
const DESTINATION_SPLIT_Y = PLAZA_HEIGHT + 0.12 * BEACH_HEIGHT;
const WORKING_ANCHOR_X = 0.45;
const IDLE_ANCHOR_X = 0.78;
const RESIDENT_ANCHOR_Y = 0.72;

export function normalizeStatus(value: string): AgentStatus {
  return value === "idle" || value === "working" || value === "blocked" || value === "done"
    ? value
    : "unknown";
}

interface Point { x: number; y: number; }

function gridOffsets(cols: number, dx: number): Point[] {
  return Array.from({ length: cols }, (_, index) => ({
    x: (index - (cols - 1) / 2) * dx,
    y: 0,
  }));
}

function farthestOrder(points: Point[], seeds: number[]): number[] {
  const order = [...seeds];
  const remaining: number[] = [];
  for (let i = 0; i < points.length; i += 1) if (!order.includes(i)) remaining.push(i);
  while (remaining.length > 0) {
    let best = remaining[0];
    let bestDistance = -1;
    for (const index of remaining) {
      let nearest = Infinity;
      for (const used of order) {
        const dx = points[index].x - points[used].x;
        const dy = points[index].y - points[used].y;
        nearest = Math.min(nearest, dx * dx + dy * dy);
      }
      if (nearest > bestDistance + 1e-9) {
        bestDistance = nearest;
        best = index;
      }
    }
    order.push(best);
    remaining.splice(remaining.indexOf(best), 1);
  }
  return order;
}

function centerOutOrder(offsets: Point[]): number[] {
  const center = (offsets.length - 1) / 2;
  return offsets
    .map((_, index) => index)
    .sort((a, b) => {
      const da = Math.abs(a - center);
      const db = Math.abs(b - center);
      const parity = (Math.floor(da) % 2) - (Math.floor(db) % 2);
      if (parity !== 0) return parity;
      if (da !== db) return da - db;
      return a - b;
    });
}

interface DestinationGrid { offsets: Point[]; order: number[]; }

function destinationGrid(
  count: number, cols: number, dx: number, seeds: (cols: number) => number[],
): DestinationGrid {
  if (count > VISIBLE_SOFT_LIMIT) {
    cols = count;
    dx = Math.min(dx, WORLD_WIDTH / cols);
  }
  const offsets = gridOffsets(cols, dx);
  return { offsets, order: farthestOrder(offsets, seeds(cols)) };
}

function destinationSlot(plan: DestinationGrid, slot: number, top: number, anchorY: number): Point {
  const offset = plan.offsets[plan.order[slot]];
  return { x: WORLD_WIDTH / 2 + offset.x, y: top + anchorY + offset.y };
}

function sharedHeight(count: number, aspect: number, offsets: Point[], bounds: number): number {
  if (count < 2) return Math.min(BASE_SPRITE_HEIGHT, bounds);
  let maxHeight = Math.min(BASE_SPRITE_HEIGHT, bounds);
  for (let i = 0; i < count; i += 1) {
    for (let j = i + 1; j < count; j += 1) {
      const dx = Math.abs(offsets[i].x - offsets[j].x);
      const dy = Math.abs(offsets[i].y - offsets[j].y);
      const allowed = Math.max(dy - 6, (dx - 6) / aspect);
      if (allowed < maxHeight) maxHeight = allowed;
    }
  }
  return maxHeight;
}

function destinationHeight(
  count: number, plan: DestinationGrid, anchorY: number,
  bandTop: number, bandBottom: number, aspect: number,
): number {
  const offsets = plan.order.slice(0, count).map((index) => plan.offsets[index]);
  let bounds = Infinity;
  for (const offset of offsets) {
    const y = anchorY + offset.y;
    bounds = Math.min(bounds, 2 * (y - bandTop), 2 * (bandBottom - y));
  }
  return sharedHeight(count, aspect, offsets, bounds);
}

export interface LayoutInput { paneId: string; plot: number; status: AgentStatus; }
export interface LayoutCell { row: number; col: number; x: number; y: number; width: number; height: number; color: RoofColor; }

export interface PlacedResident {
  paneId: string; plot: number; status: AgentStatus; sprite: SpriteName;
  roof: RoofColor; color: string; cellIndex: number; x: number; y: number; width: number; height: number;
}

export interface ResortLayout {
  width: number; height: number; rows: number; compact: boolean;
  cells: LayoutCell[]; residents: PlacedResident[];
}

function placed(resident: LayoutInput, status: AgentStatus, roof: RoofColor, cellIndex: number, sprite: SpriteName, x: number, y: number, width: number, height: number): PlacedResident {
  return {
    paneId: resident.paneId, plot: resident.plot, status, sprite, roof,
    color: residentColor(resident.paneId), cellIndex, x, y, width, height,
  };
}

function roofFor(plot: number): RoofColor {
  return ROOF_COLORS[((plot % ROOF_COLORS.length) + ROOF_COLORS.length) % ROOF_COLORS.length];
}

export function layoutResort(input: LayoutInput[]): ResortLayout {
  const sorted = [...input].sort((a, b) => a.plot - b.plot);
  const maxPlot = sorted.reduce((max, resident) => Math.max(max, resident.plot), -1);
  // Keep authoritative plot positions while they fit one screen; only reflow
  // rows when sparse logical plots would spill past the five-row reference.
  const compact = sorted.length <= VISIBLE_SOFT_LIMIT && maxPlot >= VISIBLE_SOFT_LIMIT + 1;
  const rows = compact
    ? Math.max(2, Math.ceil(sorted.length / COLS))
    : Math.max(2, Math.ceil((maxPlot + 1) / COLS));
  const height = worldHeight(rows);
  const bottom = height - BOTTOM_AREA;
  const blockedCount = sorted.filter((resident) => normalizeStatus(resident.status) === "blocked").length;
  const doneCount = sorted.filter((resident) => normalizeStatus(resident.status) === "done").length;
  const blockedAnchor = blockedCount === 1 ? BLOCKED_ANCHOR_Y : BLOCKED_ROW_Y;
  const blockedPlan = destinationGrid(
    blockedCount, BLOCKED_COLS, SLOT_DX, (cols) => [Math.floor(cols / 2)],
  );
  // Blocked residents wait around reception, not at the far plaza edges.
  blockedPlan.order = centerOutOrder(blockedPlan.offsets);
  const donePlan = destinationGrid(doneCount, DONE_COLS, SLOT_DX, () => [5, 19]);
  const blockedH = destinationHeight(
    blockedCount, blockedPlan, blockedAnchor, 0, DESTINATION_SPLIT_Y, SPRITE_ASPECT.blocked,
  );
  const doneH = destinationHeight(
    doneCount, donePlan, PLAZA_HEIGHT + DONE_ANCHOR_Y, DESTINATION_SPLIT_Y, BOTTOM_AREA, SPRITE_ASPECT.done,
  );
  const cells: LayoutCell[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < COLS; col += 1) {
      const index = row * COLS + col;
      cells.push({
        row,
        col,
        x: HOUSE_MARGIN_X + col * (HOUSE_WIDTH + HOUSE_GAP_X),
        y: bottom - (row + 1) * HOUSE_HEIGHT - row * ROW_GAP,
        width: HOUSE_WIDTH,
        height: HOUSE_HEIGHT,
        color: ROOF_COLORS[index % ROOF_COLORS.length],
      });
    }
  }
  let blockedUsed = 0;
  let doneUsed = 0;
  const residents: PlacedResident[] = sorted.map((resident, sortedIndex) => {
    const status = normalizeStatus(resident.status);
    const cellIndex = compact ? sortedIndex : resident.plot;
    const cellRow = Math.floor(cellIndex / COLS);
    const cellCol = cellIndex % COLS;
    const cellX = HOUSE_MARGIN_X + cellCol * (HOUSE_WIDTH + HOUSE_GAP_X);
    const cellY = bottom - (cellRow + 1) * HOUSE_HEIGHT - cellRow * ROW_GAP;
    const roof = roofFor(resident.plot);
    if (cellIndex >= 0 && cellIndex < cells.length) cells[cellIndex].color = roof;
    if (status === "blocked") {
      const point = destinationSlot(blockedPlan, blockedUsed++, bottom, blockedAnchor);
      return placed(resident, status, roof, cellIndex, "blocked", point.x, point.y, blockedH * SPRITE_ASPECT.blocked, blockedH);
    }
    if (status === "done") {
      const point = destinationSlot(donePlan, doneUsed++, bottom + PLAZA_HEIGHT, DONE_ANCHOR_Y);
      return placed(resident, status, roof, cellIndex, "done", point.x, point.y, doneH * SPRITE_ASPECT.done, doneH);
    }
    const sprite: SpriteName = status === "working" ? "working" : status === "idle" ? "idle" : "unknown";
    const anchorX = status === "working" ? WORKING_ANCHOR_X : IDLE_ANCHOR_X;
    return placed(resident, status, roof, cellIndex, sprite,
      cellX + anchorX * HOUSE_WIDTH, cellY + RESIDENT_ANCHOR_Y * HOUSE_HEIGHT,
      BASE_SPRITE_HEIGHT * SPRITE_ASPECT[sprite], BASE_SPRITE_HEIGHT);
  });
  return { width: WORLD_WIDTH, height, rows, compact, cells, residents };
}

export interface ViewState { scale: number; offsetX: number; offsetY: number; }

export function containScale(vw: number, vh: number, worldW: number, worldH: number): number {
  return Math.min(vw / worldW, vh / worldH);
}

export function defaultView(
  vw: number, vh: number, worldW: number, worldH: number, residentCount: number,
): ViewState {
  if (residentCount <= VISIBLE_SOFT_LIMIT) {
    const scale = containScale(vw, vh, worldW, worldH);
    return {
      scale,
      offsetX: (vw - worldW * scale) / 2,
      offsetY: (vh - worldH * scale) / 2,
    };
  }
  const scale = Math.max(vw / worldW, vh / (4 * HOUSE_HEIGHT)) * 1.05;
  return { scale, offsetX: (vw - worldW * scale) / 2, offsetY: 0 };
}

function clampNumber(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function clampView(
  view: ViewState, vw: number, vh: number, worldW: number, worldH: number, residentCount: number,
): ViewState {
  const base = defaultView(vw, vh, worldW, worldH, residentCount);
  const scale = clampNumber(view.scale, base.scale, base.scale * 32);
  const scaledW = worldW * scale;
  const scaledH = worldH * scale;
  const offsetX =
    scaledW <= vw ? (vw - scaledW) / 2 : clampNumber(view.offsetX, vw - scaledW, 0);
  const offsetY =
    scaledH <= vh ? (vh - scaledH) / 2 : clampNumber(view.offsetY, vh - scaledH, 0);
  return { scale, offsetX, offsetY };
}

export function panBy(
  view: ViewState, dx: number, dy: number,
  vw: number, vh: number, worldW: number, worldH: number, residentCount: number,
): ViewState {
  return clampView(
    { scale: view.scale, offsetX: view.offsetX + dx, offsetY: view.offsetY + dy },
    vw,
    vh,
    worldW,
    worldH,
    residentCount,
  );
}

export function zoomAt(
  view: ViewState, factor: number, anchorX: number, anchorY: number,
  vw: number, vh: number, worldW: number, worldH: number, residentCount: number,
): ViewState {
  const base = defaultView(vw, vh, worldW, worldH, residentCount);
  const scale = clampNumber(view.scale * factor, base.scale, base.scale * 4);
  const worldX = (anchorX - view.offsetX) / view.scale;
  const worldY = (anchorY - view.offsetY) / view.scale;
  return clampView(
    { scale, offsetX: anchorX - worldX * scale, offsetY: anchorY - worldY * scale },
    vw,
    vh,
    worldW,
    worldH,
    residentCount,
  );
}

export interface ScreenRect { left: number; top: number; right: number; bottom: number; }

function isFreePoint(x: number, y: number, vw: number, vh: number, blocked: ScreenRect[]): boolean {
  if (x < 40 || x > vw - 40 || y < 40 || y > vh - 40) return false;
  return !blocked.some((r) => x >= r.left - 130 && x <= r.right + 130 && y >= r.top - 130 && y <= r.bottom + 130);
}

function nearestFreePoint(px: number, py: number, vw: number, vh: number, blocked: ScreenRect[]): Point | null {
  let best: Point | null = null;
  let bestDistance = Infinity;
  for (let y = 40; y <= vh - 40; y += 12) {
    for (let x = 40; x <= vw - 40; x += 12) {
      if (!isFreePoint(x, y, vw, vh, blocked)) continue;
      const d = (x - px) * (x - px) + (y - py) * (y - py);
      if (d < bestDistance) { bestDistance = d; best = { x, y }; }
    }
  }
  return best;
}

export function focusView(view: ViewState, targetX: number, targetY: number, vw: number, vh: number, blocked: ScreenRect[], worldW: number, worldH: number, residentCount: number): ViewState {
  const screenX = view.offsetX + targetX * view.scale;
  const screenY = view.offsetY + targetY * view.scale;
  if (isFreePoint(screenX, screenY, vw, vh, blocked)) return view;
  const destination = nearestFreePoint(screenX, screenY, vw, vh, blocked);
  if (!destination) return view;
  const base = defaultView(vw, vh, worldW, worldH, residentCount);
  const needed = Math.max(
    view.scale, destination.x / Math.max(1, targetX),
    (vw - destination.x) / Math.max(1, worldW - targetX),
    destination.y / Math.max(1, targetY),
    (vh - destination.y) / Math.max(1, worldH - targetY),
  );
  const scale = Math.min(needed, base.scale * 32);
  const offsetX = destination.x - targetX * scale;
  const offsetY = destination.y - targetY * scale;
  return clampView({ scale, offsetX, offsetY }, vw, vh, worldW, worldH, residentCount);
}

function recordFromRow(row: AgentRow, status: AgentStatus, plot: number, previous?: ResidentRecord): ResidentRecord {
  return {
    ...(previous ?? {}), ...row,
    pane_id: row.pane_id,
    name: row.name ?? null,
    display_name: row.display_name ?? null,
    terminal_title_stripped: row.terminal_title_stripped ?? null,
    agent: row.agent ?? null,
    agent_status: status,
    status_since: row.status_since ?? previous?.status_since ?? new Date().toISOString(),
    last_change_seq: row.last_change_seq ?? previous?.last_change_seq ?? 0,
    plot,
  };
}

export class ResortState {
  private readonly residents = new Map<string, ResidentRecord>();
  private readonly rosterListeners = new Set<() => void>();
  private readonly eventListeners = new Set<(event: BridgeEvent) => void>();
  private highlighted: string | null = null;
  private highlightTimer: ReturnType<typeof setTimeout> | null = null;
  applySnapshot(rows: AgentRow[]): void {
    let changed = false;
    const seen = new Set<string>();
    for (const row of rows ?? []) {
      if (!row || typeof row.pane_id !== "string" || !row.pane_id) continue;
      seen.add(row.pane_id);
    }
    for (const paneId of [...this.residents.keys()]) {
      if (!seen.has(paneId)) {
        this.residents.delete(paneId);
        changed = true;
      }
    }
    if (this.highlighted && !this.residents.has(this.highlighted)) this.clearHighlight(false);
    for (const row of rows ?? []) {
      if (!row || typeof row.pane_id !== "string" || !row.pane_id) continue;
      const status = normalizeStatus(row.agent_status);
      const previous = this.residents.get(row.pane_id);
      const next = previous
        ? recordFromRow(row, status, previous.plot, previous)
        : recordFromRow(row, status, this.nextPlot());
      if (!previous) changed = true;
      else if (
        next.name !== previous.name || next.display_name !== previous.display_name ||
        next.terminal_title_stripped !== previous.terminal_title_stripped ||
        next.agent !== previous.agent || next.agent_status !== previous.agent_status ||
        next.status_since !== previous.status_since || next.last_change_seq !== previous.last_change_seq
      ) changed = true;
      this.residents.set(row.pane_id, next);
    }
    if (changed) this.emitRoster();
  }
  applyEvent(event: BridgeEvent): void {
    if (!event || typeof event.pane_id !== "string" || !event.pane_id) return;
    const status = normalizeStatus(event.status);
    const previous = this.residents.get(event.pane_id);
    if (previous) {
      this.residents.set(event.pane_id, {
        ...previous,
        name: event.name ?? previous.name,
        display_name: event.display_name ?? previous.display_name ?? null,
        terminal_title_stripped:
          event.terminal_title_stripped ?? previous.terminal_title_stripped ?? null,
        agent: event.agent ?? previous.agent,
        agent_status: status,
        status_since: event.at || previous.status_since,
      });
    } else {
      this.residents.set(event.pane_id, {
        pane_id: event.pane_id,
        name: event.name ?? null,
        display_name: event.display_name ?? null,
        terminal_title_stripped: event.terminal_title_stripped ?? null,
        agent: event.agent ?? null,
        agent_status: status,
        status_since: event.at || new Date().toISOString(),
        last_change_seq: 0,
        plot: this.nextPlot(),
      });
    }
    for (const listener of this.eventListeners) listener(event);
    this.emitRoster();
  }
  getRoster(): AgentRow[] {
    return this.getResidents().map((resident) => resident.row);
  }
  getResidents(): Resident[] {
    return [...this.residents.values()]
      .sort((a, b) => a.plot - b.plot)
      .map((row) => ({ paneId: row.pane_id, plot: row.plot, status: row.agent_status, row }));
  }
  onRosterChange(listener: () => void): () => void {
    this.rosterListeners.add(listener);
    return () => this.rosterListeners.delete(listener);
  }
  onEvent(listener: (event: BridgeEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => this.eventListeners.delete(listener);
  }
  highlight(paneId: string, durationMs = 2500): boolean {
    if (!this.residents.has(paneId)) return false;
    if (this.highlightTimer) clearTimeout(this.highlightTimer);
    this.highlightTimer = null;
    this.highlighted = paneId;
    if (durationMs > 0) {
      const timer = setTimeout(() => {
        this.highlightTimer = null;
        this.clearHighlight(true);
      }, durationMs);
      (timer as unknown as { unref?: () => void }).unref?.();
      this.highlightTimer = timer;
    }
    this.emitRoster();
    return true;
  }
  getHighlighted(): string | null {
    return this.highlighted;
  }
  clearHighlight(emit = true): void {
    if (this.highlightTimer) clearTimeout(this.highlightTimer);
    this.highlightTimer = null;
    if (this.highlighted === null) return;
    this.highlighted = null;
    if (emit) this.emitRoster();
  }
  private nextPlot(): number {
    const used = new Set<number>();
    for (const resident of this.residents.values()) used.add(resident.plot);
    let plot = 0;
    while (used.has(plot)) plot += 1;
    return plot;
  }
  private emitRoster(): void {
    for (const listener of this.rosterListeners) listener();
  }
}
