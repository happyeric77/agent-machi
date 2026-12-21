import { resolveDisplayName } from "./display.ts";
import {
  BEACH_HEIGHT,
  PLAZA_HEIGHT,
  clampView,
  gridBottom,
  type AgentRow,
  type LayoutCell,
  type ResortLayout,
  type ResortState,
  type ViewState,
} from "./resort.ts";

export interface ResidentDetail {
  name: string;
  state: string;
  title: string;
  agent: string;
}

export function residentDetail(row: AgentRow): ResidentDetail {
  return {
    name: resolveDisplayName(row),
    state: row.agent_status || "unknown",
    title: row.terminal_title_stripped?.trim() ?? "",
    agent: row.agent?.trim() ?? "",
  };
}

export interface PickTarget {
  paneId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  cellIndex: number;
}

export function pickResidentAt(
  x: number,
  y: number,
  targets: PickTarget[],
  pad = 0,
): string | null {
  let best: PickTarget | null = null;
  let bestDistance = Infinity;
  for (const target of targets) {
    const inside =
      x >= target.x - target.width / 2 - pad &&
      x <= target.x + target.width / 2 + pad &&
      y >= target.y - target.height / 2 - pad &&
      y <= target.y + target.height / 2 + pad;
    if (!inside) continue;
    const distance = (x - target.x) ** 2 + (y - target.y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = target;
    }
  }
  return best ? best.paneId : null;
}

export function hitVillaCell(x: number, y: number, cells: LayoutCell[]): number | null {
  for (let index = 0; index < cells.length; index += 1) {
    const cell = cells[index];
    if (x >= cell.x && x <= cell.x + cell.width && y >= cell.y && y <= cell.y + cell.height) {
      return index;
    }
  }
  return null;
}

export function shouldShowMinimap(
  view: ViewState,
  vw: number,
  vh: number,
  worldW: number,
  worldH: number,
  residentCount: number,
): boolean {
  if (residentCount > 24) return true;
  return worldW * view.scale > vw + 0.5 || worldH * view.scale > vh + 0.5;
}

export function minimapSize(
  worldW: number,
  worldH: number,
  width = 180,
): { width: number; height: number } {
  return { width, height: Math.max(1, Math.round((width * worldH) / worldW)) };
}

export function worldToMinimap(
  x: number,
  y: number,
  worldW: number,
  worldH: number,
  mapW: number,
  mapH: number,
): { x: number; y: number } {
  return { x: (x / worldW) * mapW, y: (y / worldH) * mapH };
}

export function minimapToWorld(
  x: number,
  y: number,
  mapW: number,
  mapH: number,
  worldW: number,
  worldH: number,
): { x: number; y: number } {
  const cx = Math.min(Math.max(x, 0), mapW);
  const cy = Math.min(Math.max(y, 0), mapH);
  return { x: (cx / mapW) * worldW, y: (cy / mapH) * worldH };
}

export interface WorldRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function viewportWorldRect(
  view: ViewState,
  vw: number,
  vh: number,
  worldW: number,
  worldH: number,
): WorldRect {
  const left = Math.max(0, -view.offsetX / view.scale);
  const top = Math.max(0, -view.offsetY / view.scale);
  const right = Math.min(worldW, (vw - view.offsetX) / view.scale);
  const bottom = Math.min(worldH, (vh - view.offsetY) / view.scale);
  return {
    x: left,
    y: top,
    width: Math.max(0, right - left),
    height: Math.max(0, bottom - top),
  };
}

export function centerViewOn(
  view: ViewState,
  worldX: number,
  worldY: number,
  vw: number,
  vh: number,
  worldW: number,
  worldH: number,
  residentCount: number,
): ViewState {
  return clampView(
    {
      scale: view.scale,
      offsetX: vw / 2 - worldX * view.scale,
      offsetY: vh / 2 - worldY * view.scale,
    },
    vw,
    vh,
    worldW,
    worldH,
    residentCount,
  );
}

const ROOF_FILL: Record<string, string> = {
  teal: "#4f9f98",
  red: "#c96b5a",
  yellow: "#c9a54a",
  purple: "#8374b5",
  green: "#6aa879",
};

function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  return element;
}

export class DetailCard {
  private readonly root = createElement("aside", "detail-card");
  private readonly closeButton = createElement("button", "detail-close");
  private readonly nameElement = createElement("div", "detail-name");
  private readonly stateElement = createElement("div", "detail-value");
  private readonly titleElement = createElement("div", "detail-value");
  private readonly agentElement = createElement("div", "detail-value");
  private selected: string | null = null;
  private anchorX = 0;
  private anchorY = 0;
  private readonly state: ResortState;

  constructor(state: ResortState) {
    this.state = state;
    this.root.hidden = true;
    this.root.setAttribute("role", "dialog");
    this.root.setAttribute("aria-label", "Resident details");
    this.closeButton.type = "button";
    this.closeButton.textContent = "×";
    this.closeButton.setAttribute("aria-label", "Close details");
    this.closeButton.addEventListener("click", () => this.close());
    this.root.appendChild(this.closeButton);
    this.root.appendChild(this.nameElement);
    this.root.appendChild(this.row("State", this.stateElement));
    this.root.appendChild(this.row("Task", this.titleElement));
    this.root.appendChild(this.row("Agent", this.agentElement));
    document.body.appendChild(this.root);
    document.addEventListener("mousedown", this.onOutside);
    document.addEventListener("touchstart", this.onOutside, { passive: true });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.close();
    });
    this.state.onRosterChange(() => {
      if (this.selected !== null) this.render();
    });
  }

  private row(label: string, value: HTMLElement): HTMLElement {
    const row = createElement("div", "detail-row");
    const key = createElement("span", "detail-key");
    key.textContent = label;
    row.appendChild(key);
    row.appendChild(value);
    return row;
  }

  private readonly onOutside = (event: Event): void => {
    if (this.selected === null) return;
    const target = event.target as Node | null;
    if (target && this.root.contains(target)) return;
    this.close();
  };

  open(paneId: string, clientX: number, clientY: number): void {
    this.selected = paneId;
    this.anchorX = clientX;
    this.anchorY = clientY;
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    if (this.selected === null && this.root.hidden) return;
    this.selected = null;
    this.root.hidden = true;
  }

  private render(): void {
    const row = this.state.getRoster().find((entry) => entry.pane_id === this.selected);
    if (!row) {
      this.close();
      return;
    }
    const detail = residentDetail(row);
    this.nameElement.textContent = detail.name;
    this.stateElement.textContent = detail.state;
    this.titleElement.textContent = detail.title || "No task title";
    this.titleElement.classList.toggle("is-empty", !detail.title);
    this.agentElement.textContent = detail.agent || "—";
    this.agentElement.classList.toggle("is-empty", !detail.agent);
    this.place();
  }

  private place(): void {
    const width = this.root.offsetWidth || 220;
    const height = this.root.offsetHeight || 120;
    const left = Math.min(
      Math.max(8, this.anchorX + 12),
      Math.max(8, window.innerWidth - width - 8),
    );
    const top = Math.min(
      Math.max(8, this.anchorY + 12),
      Math.max(8, window.innerHeight - height - 8),
    );
    this.root.style.left = `${left}px`;
    this.root.style.top = `${top}px`;
  }
}

export class Minimap {
  private readonly canvas = createElement("canvas", "minimap");
  private readonly ctx: CanvasRenderingContext2D;
  private mapWidth = 180;
  private mapHeight = 108;
  private layout: ResortLayout | null = null;
  private view: ViewState | null = null;
  private readonly interactive: boolean;
  private readonly onPan: (worldX: number, worldY: number) => void;

  constructor(
    interactive: boolean,
    onPan: (worldX: number, worldY: number) => void,
  ) {
    this.interactive = interactive;
    this.onPan = onPan;
    this.canvas.hidden = true;
    this.canvas.setAttribute("aria-label", "Resort minimap");
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    this.ctx = ctx;
    this.canvas.addEventListener("click", (event) => {
      if (!this.interactive || !this.layout || !this.view) return;
      const rect = this.canvas.getBoundingClientRect();
      const world = minimapToWorld(
        event.clientX - rect.left,
        event.clientY - rect.top,
        this.mapWidth,
        this.mapHeight,
        this.layout.width,
        this.layout.height,
      );
      this.onPan(world.x, world.y);
    });
    document.body.appendChild(this.canvas);
  }

  update(layout: ResortLayout, view: ViewState, vw: number, vh: number): void {
    const show = shouldShowMinimap(
      view,
      vw,
      vh,
      layout.width,
      layout.height,
      layout.residents.length,
    );
    this.canvas.hidden = !show;
    if (!show) return;
    this.layout = layout;
    this.view = view;
    const size = minimapSize(layout.width, layout.height);
    this.mapWidth = size.width;
    this.mapHeight = size.height;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const backingWidth = Math.max(1, Math.round(this.mapWidth * ratio));
    const backingHeight = Math.max(1, Math.round(this.mapHeight * ratio));
    if (this.canvas.width !== backingWidth) this.canvas.width = backingWidth;
    if (this.canvas.height !== backingHeight) this.canvas.height = backingHeight;
    this.canvas.style.width = `${this.mapWidth}px`;
    this.canvas.style.height = `${this.mapHeight}px`;
    this.draw(layout, view, vw, vh, ratio);
  }

  private draw(
    layout: ResortLayout,
    view: ViewState,
    vw: number,
    vh: number,
    ratio: number,
  ): void {
    const ctx = this.ctx;
    const mapW = this.mapWidth;
    const mapH = this.mapHeight;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = "#141c18";
    ctx.fillRect(0, 0, mapW, mapH);
    const mapPoint = (x: number, y: number) =>
      worldToMinimap(x, y, layout.width, layout.height, mapW, mapH);
    const bottom = gridBottom(layout.rows);
    const fillWorldRect = (x: number, y: number, w: number, h: number, color: string): void => {
      const p1 = mapPoint(x, y);
      const p2 = mapPoint(x + w, y + h);
      ctx.fillStyle = color;
      ctx.fillRect(p1.x, p1.y, Math.max(1, p2.x - p1.x), Math.max(1, p2.y - p1.y));
    };
    fillWorldRect(0, bottom, layout.width, PLAZA_HEIGHT, "#8a6a45");
    fillWorldRect(0, bottom + PLAZA_HEIGHT, layout.width, BEACH_HEIGHT, "#d1b078");
    const seaTop = bottom + PLAZA_HEIGHT + BEACH_HEIGHT * 0.45;
    fillWorldRect(0, seaTop, layout.width, layout.height - seaTop, "#3d7f9b");
    for (const cell of layout.cells) {
      fillWorldRect(cell.x, cell.y, cell.width, cell.height, ROOF_FILL[cell.color] ?? "#888");
    }
    for (const resident of layout.residents) {
      if (resident.status !== "blocked") continue;
      const point = mapPoint(resident.x, resident.y);
      ctx.beginPath();
      ctx.arc(point.x, point.y, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = "#ff3b30";
      ctx.fill();
    }
    const visible = viewportWorldRect(view, vw, vh, layout.width, layout.height);
    const topLeft = mapPoint(visible.x, visible.y);
    const bottomRight = mapPoint(visible.x + visible.width, visible.y + visible.height);
    ctx.strokeStyle = "#ffe066";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(
      topLeft.x + 0.75,
      topLeft.y + 0.75,
      Math.max(1, bottomRight.x - topLeft.x - 1.5),
      Math.max(1, bottomRight.y - topLeft.y - 1.5),
    );
  }
}
