import gardenBg from "../assets/resort/garden-bg.jpg";
import houseGreen from "../assets/resort/house-green.png";
import housePurple from "../assets/resort/house-purple.png";
import houseRed from "../assets/resort/house-red.png";
import houseTeal from "../assets/resort/house-teal.png";
import houseYellow from "../assets/resort/house-yellow.png";
import residentBlocked from "../assets/resort/resident-blocked.png";
import residentDone from "../assets/resort/resident-done.png";
import residentIdle from "../assets/resort/resident-idle.png";
import residentUnknown from "../assets/resort/resident-unknown.png";
import residentWalking from "../assets/resort/resident-walking.png";
import residentWorking from "../assets/resort/resident-working.png";
import umbrellaGreen from "../assets/resort/umbrella-green.png";
import umbrellaPurple from "../assets/resort/umbrella-purple.png";
import umbrellaRed from "../assets/resort/umbrella-red.png";
import umbrellaTeal from "../assets/resort/umbrella-teal.png";
import umbrellaYellow from "../assets/resort/umbrella-yellow.png";
import {
  FRAME_INTERVAL_MS,
  advanceMotions,
  residentPhase,
  residentPose,
  residentSprite,
  shouldAdvanceFrame,
  syncMotions,
  type ResidentMotion,
} from "./animation.ts";
import { lampPoints, nightAmount, nightTintAlpha } from "./daynight.ts";
import { resolveDisplayName, truncateLabel } from "./display.ts";
import {
  DetailCard,
  Minimap,
  centerViewOn,
  hitVillaCell,
  pickResidentAt,
  type PickTarget,
} from "./interaction.ts";
import {
  BOTTOM_AREA,
  HOUSE_WIDTH,
  ROOF_COLORS,
  ROOF_TINTS,
  WORLD_WIDTH,
  defaultView,
  focusView,
  layoutResort,
  panBy,
  spriteSize,
  zoomAt,
  type PlacedResident,
  type ResortLayout,
  type ResortState,
  type RoofColor,
  type ScreenRect,
  type SpriteName,
  type ViewState,
} from "./resort.ts";

const HOUSE_URLS: Record<RoofColor, string> = {
  teal: houseTeal,
  red: houseRed,
  yellow: houseYellow,
  purple: housePurple,
  green: houseGreen,
};

const UMBRELLA_URLS: Record<RoofColor, string> = {
  teal: umbrellaTeal,
  red: umbrellaRed,
  yellow: umbrellaYellow,
  purple: umbrellaPurple,
  green: umbrellaGreen,
};

const SPRITE_URLS: Record<SpriteName, string> = {
  working: residentWorking,
  idle: residentIdle,
  blocked: residentBlocked,
  done: residentDone,
  unknown: residentUnknown,
  walking: residentWalking,
};

const UMBRELLA_W = 128;
const UMBRELLA_H = 98;
const BG_SPLIT_SRC_Y = 442;

function isReady(image: HTMLImageElement | null | undefined): image is HTMLImageElement {
  return !!image && image.complete && image.naturalWidth > 0;
}

function layoutKey(layout: ResortLayout): string {
  return `${layout.rows}:${layout.compact}:${layout.residents.length}:${layout.height}`;
}

export class ResortRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly houses: Partial<Record<RoofColor, HTMLImageElement>> = {};
  private readonly umbrellas: Partial<Record<RoofColor, HTMLImageElement>> = {};
  private readonly sprites: Partial<Record<SpriteName, HTMLImageElement>> = {};
  private readonly tinted = new Map<string, HTMLCanvasElement>();
  private background: HTMLImageElement | null = null;
  private readyAssets = 0;
  private readonly totalAssets =
    Object.keys(HOUSE_URLS).length + Object.keys(UMBRELLA_URLS).length +
    Object.keys(SPRITE_URLS).length + 1;
  private cssWidth = 1;
  private cssHeight = 1;
  private backingWidth = 1;
  private backingHeight = 1;
  private readonly scene: HTMLCanvasElement;
  private readonly sceneCtx: CanvasRenderingContext2D;
  private backgroundDirty = true;
  private readonly motions = new Map<string, ResidentMotion>();
  private readonly phases = new Map<string, number>();
  private time = 0;
  private lastFrameTime = 0;
  private timerId: number | null = null;
  private viewHidden = false;
  private frames = 0;
  private layout: ResortLayout;
  private currentKey = "";
  private view: ViewState = { scale: 1, offsetX: 0, offsetY: 0 };
  private dragging = false;
  private dragX = 0;
  private dragY = 0;
  private touchId: number | null = null;
  private touchX = 0;
  private touchY = 0;
  private pinching = false;
  private pinchDistance = 0;
  private downX = 0;
  private downY = 0;
  private moved = false;
  private tapMoved = false;
  private tapId: number | null = null;
  private night = nightAmount(new Date());
  private lastNightCheck = performance.now();
  private readonly detailCard: DetailCard;
  private readonly minimap: Minimap;
  constructor(
    parent: HTMLElement,
    private readonly state: ResortState,
    private readonly hint: HTMLElement | null = null,
    private readonly interactive = true,
  ) {
    this.canvas = document.createElement("canvas");
    this.canvas.id = "resort-canvas";
    this.canvas.setAttribute("aria-label", "Agent resort view");
    parent.appendChild(this.canvas);
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");
    this.ctx = ctx;
    this.scene = document.createElement("canvas");
    this.scene.id = "resort-scene";
    this.scene.setAttribute("aria-hidden", "true");
    parent.insertBefore(this.scene, this.canvas);
    const sceneCtx = this.scene.getContext("2d");
    if (!sceneCtx) throw new Error("Canvas 2D unavailable");
    this.sceneCtx = sceneCtx;
    this.layout = layoutResort(state.getResidents());
    syncMotions(this.motions, this.layout);
    this.detailCard = new DetailCard(state);
    this.minimap = new Minimap(interactive, (worldX, worldY) => this.centerOnWorld(worldX, worldY));
    this.loadImages();
    this.bindInput();
    state.onRosterChange(() => this.sync());
    window.addEventListener("resize", () => this.resize());
    window.addEventListener("orientationchange", () => this.resize());
    document.addEventListener("visibilitychange", () => this.onVisibilityChange());
    if (typeof IntersectionObserver !== "undefined") {
      new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        this.viewHidden = !entry.isIntersecting;
        if (this.viewHidden) {
          this.stopTimer();
        } else {
          this.lastFrameTime = 0;
          this.minimap.update(this.layout, this.view, this.cssWidth, this.cssHeight);
          this.requestFrame();
        }
      }).observe(this.canvas);
    }
    this.resize();
  }
  resetView(): void {
    this.view = defaultView(
      this.cssWidth,
      this.cssHeight,
      this.layout.width,
      this.layout.height,
      this.layout.residents.length,
    );
    this.backgroundDirty = true;
    this.draw();
  }
  getResidentScreenPoints(): { paneId: string; x: number; y: number }[] {
    return this.layout.residents.map((resident) => {
      const motion = this.motions.get(resident.paneId);
      const x = motion ? motion.x : resident.x;
      const y = motion ? motion.y : resident.y;
      return {
        paneId: resident.paneId,
        x: this.view.offsetX + x * this.view.scale,
        y: this.view.offsetY + y * this.view.scale,
      };
    });
  }
  private isPaused(): boolean {
    return document.hidden || this.viewHidden;
  }
  private stopTimer(): void {
    if (this.timerId !== null) window.clearTimeout(this.timerId);
    this.timerId = null;
    this.lastFrameTime = 0;
  }
  private onVisibilityChange(): void {
    if (this.isPaused()) {
      this.stopTimer();
      return;
    }
    this.lastFrameTime = 0;
    this.minimap.update(this.layout, this.view, this.cssWidth, this.cssHeight);
    this.requestFrame();
  }
  private requestFrame(): void {
    if (this.timerId !== null || this.isPaused()) return;
    const now = performance.now();
    if (this.lastFrameTime === 0) this.lastFrameTime = now;
    const wait = Math.max(0, FRAME_INTERVAL_MS - (now - this.lastFrameTime));
    this.timerId = window.setTimeout(this.onFrame, wait);
  }
  private readonly onFrame = (): void => {
    this.timerId = null;
    if (this.isPaused()) {
      this.lastFrameTime = 0;
      return;
    }
    const now = performance.now();
    if (!shouldAdvanceFrame(this.lastFrameTime, now)) {
      this.requestFrame();
      return;
    }
    const dt = Math.min(0.25, Math.max(0, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;
    this.time += dt;
    if (now - this.lastNightCheck >= 30000) {
      this.lastNightCheck = now;
      const nextNight = nightAmount(new Date());
      if (Math.abs(nextNight - this.night) > 0.001) {
        this.night = nextNight;
        this.backgroundDirty = true;
      }
    }
    this.advance(dt);
    this.render();
    this.requestFrame();
  };
  private advance(dt: number): void {
    advanceMotions(this.motions, dt);
  }
  private isVisible(x: number, y: number, width: number, height: number): boolean {
    const left = this.view.offsetX + (x - width / 2) * this.view.scale;
    const right = this.view.offsetX + (x + width / 2) * this.view.scale;
    const top = this.view.offsetY + (y - height / 2) * this.view.scale;
    const bottom = this.view.offsetY + (y + height / 2) * this.view.scale;
    return right >= 0 && left <= this.cssWidth && bottom >= 0 && top <= this.cssHeight;
  }
  private loadImages(): void {
    const loaded = (): void => {
      this.readyAssets += 1;
      if (this.readyAssets === this.totalAssets) this.canvas.dataset.assets = "ready";
      this.backgroundDirty = true;
      this.draw();
    };
    for (const color of Object.keys(HOUSE_URLS) as RoofColor[]) {
      this.loadImage(HOUSE_URLS[color], loaded, (image) => {
        this.houses[color] = image;
      });
    }
    for (const color of Object.keys(UMBRELLA_URLS) as RoofColor[]) {
      this.loadImage(UMBRELLA_URLS[color], loaded, (image) => {
        this.umbrellas[color] = image;
      });
    }
    for (const sprite of Object.keys(SPRITE_URLS) as SpriteName[]) {
      this.loadImage(SPRITE_URLS[sprite], loaded, (image) => {
        this.sprites[sprite] = image;
      });
    }
    this.loadImage(gardenBg, loaded, (image) => {
      this.background = image;
    });
  }
  private tintedSprite(
    sprite: SpriteName,
    image: HTMLImageElement | undefined,
    roof: RoofColor,
  ): HTMLCanvasElement | HTMLImageElement | null {
    if (!isReady(image)) return null;
    const key = `${sprite}:${roof}`;
    const cached = this.tinted.get(key);
    if (cached) return cached;
    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return image;
    ctx.drawImage(image, 0, 0);
    ctx.globalCompositeOperation = "source-atop";
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = ROOF_TINTS[roof];
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    this.tinted.set(key, canvas);
    return canvas;
  }
  private drawLabels(
    ctx: CanvasRenderingContext2D,
    labels: { resident: PlacedResident; motion: ResidentMotion; height: number }[],
    highlighted: string | null,
  ): void {
    if (labels.length === 0) return;
    const names = new Map(
      this.state.getRoster().map((row) => [row.pane_id, resolveDisplayName(row)]),
    );
    ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    for (const { resident, motion, height } of labels) {
      if (resident.paneId === highlighted) continue;
      const raw = names.get(resident.paneId) ?? resident.paneId;
      const name = truncateLabel(raw, 96, (text) => ctx.measureText(text).width);
      const boxW = Math.ceil(ctx.measureText(name).width) + 8;
      const boxH = 14;
      const screenX = this.view.offsetX + motion.x * this.view.scale;
      const screenY = this.view.offsetY + (motion.y - height / 2) * this.view.scale;
      const left = Math.min(
        Math.max(screenX - boxW / 2, 2),
        Math.max(2, this.cssWidth - boxW - 2),
      );
      const top = Math.min(
        Math.max(screenY - boxH - 3, 2),
        Math.max(2, this.cssHeight - boxH - 2),
      );
      ctx.fillStyle = "rgba(18, 24, 22, 0.82)";
      ctx.fillRect(left, top, boxW, boxH);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.35)";
      ctx.lineWidth = 1;
      ctx.strokeRect(left + 0.5, top + 0.5, boxW - 1, boxH - 1);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(name, left + 4, top + boxH / 2 + 0.5);
    }
  }
  private loadImage(
    url: string,
    done: () => void,
    assign: (image: HTMLImageElement) => void,
  ): void {
    const image = new Image();
    image.onload = () => {
      assign(image);
      done();
    };
    image.onerror = () => {
      done();
    };
    image.src = url;
  }
  private resize(): void {
    const parent = this.canvas.parentElement;
    const width = (parent && parent.clientWidth) || window.innerWidth || 1;
    const height = (parent && parent.clientHeight) || window.innerHeight || 1;
    this.cssWidth = Math.max(1, width);
    this.cssHeight = Math.max(1, height);
    const ratio = Math.min(
      window.devicePixelRatio || 1,
      2,
      2048 / Math.max(this.cssWidth, this.cssHeight),
    );
    this.backingWidth = Math.max(1, Math.round(this.cssWidth * ratio));
    this.backingHeight = Math.max(1, Math.round(this.cssHeight * ratio));
    if (this.canvas.width !== this.backingWidth) this.canvas.width = this.backingWidth;
    if (this.canvas.height !== this.backingHeight) this.canvas.height = this.backingHeight;
    if (this.scene.width !== this.backingWidth) this.scene.width = this.backingWidth;
    if (this.scene.height !== this.backingHeight) this.scene.height = this.backingHeight;
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.layout = layoutResort(this.state.getResidents());
    syncMotions(this.motions, this.layout);
    this.canvas.dataset.residents = String(this.layout.residents.length);
    this.canvas.dataset.rows = String(this.layout.rows);
    this.currentKey = layoutKey(this.layout);
    this.view = defaultView(
      this.cssWidth,
      this.cssHeight,
      this.layout.width,
      this.layout.height,
      this.layout.residents.length,
    );
    this.backgroundDirty = true;
    this.updateHint();
    this.draw();
  }
  private sync(): void {
    this.layout = layoutResort(this.state.getResidents());
    syncMotions(this.motions, this.layout);
    this.canvas.dataset.residents = String(this.layout.residents.length);
    this.canvas.dataset.rows = String(this.layout.rows);
    const key = layoutKey(this.layout);
    const count = this.layout.residents.length;
    if (key !== this.currentKey) {
      this.currentKey = key;
      this.view = defaultView(
        this.cssWidth,
        this.cssHeight,
        this.layout.width,
        this.layout.height,
        count,
      );
    } else {
      this.view = {
        scale: this.view.scale,
        offsetX: this.view.offsetX,
        offsetY: this.view.offsetY,
      };
    }
    this.revealHighlighted();
    this.backgroundDirty = true;
    this.updateHint();
    this.draw();
  }
  private panelRects(): ScreenRect[] {
    const rects: ScreenRect[] = [];
    const offset = this.canvas.getBoundingClientRect();
    const panels = document.querySelectorAll<HTMLElement>(".panel");
    for (let i = 0; i < panels.length; i += 1) {
      const rect = panels[i].getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        rects.push({
          left: rect.left - offset.left,
          top: rect.top - offset.top,
          right: rect.right - offset.left,
          bottom: rect.bottom - offset.top,
        });
      }
    }
    return rects;
  }
  private revealHighlighted(): void {
    const paneId = this.state.getHighlighted();
    if (!paneId) return;
    const resident = this.layout.residents.find((entry) => entry.paneId === paneId);
    if (!resident) return;
    const motion = this.motions.get(paneId);
    this.view = focusView(
      this.view,
      motion ? motion.x : resident.x,
      motion ? motion.y : resident.y,
      this.cssWidth,
      this.cssHeight,
      this.panelRects(),
      this.layout.width,
      this.layout.height,
      this.layout.residents.length,
    );
  }
  private updateHint(): void {
    if (!this.hint) return;
    const count = this.layout.residents.length;
    this.hint.textContent =
      count > 24
        ? `${count} residents · drag to pan · pinch or scroll to zoom`
        : "Drag to pan · pinch or scroll to zoom";
  }
  private bindInput(): void {
    const canvas = this.canvas;
    canvas.addEventListener("mousedown", (event) => {
      if (event.button !== 0) return;
      this.dragging = true;
      this.moved = false;
      this.dragX = event.clientX;
      this.dragY = event.clientY;
      this.downX = event.clientX;
      this.downY = event.clientY;
      canvas.classList.add("is-dragging");
      event.preventDefault();
    });
    window.addEventListener("mousemove", (event) => {
      if (!this.dragging) return;
      const dx = event.clientX - this.dragX;
      const dy = event.clientY - this.dragY;
      this.dragX = event.clientX;
      this.dragY = event.clientY;
      if (Math.abs(event.clientX - this.downX) > 4 || Math.abs(event.clientY - this.downY) > 4) {
        this.moved = true;
      }
      this.pan(dx, dy);
    });
    window.addEventListener("mouseup", (event) => {
      if (!this.dragging) return;
      const wasClick = !this.moved;
      this.dragging = false;
      canvas.classList.remove("is-dragging");
      if (wasClick) this.handleTap(event.clientX, event.clientY);
    });
    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const rect = canvas.getBoundingClientRect();
        const factor = Math.exp(-event.deltaY * 0.0015);
        this.view = zoomAt(
          this.view,
          factor,
          event.clientX - rect.left,
          event.clientY - rect.top,
          this.cssWidth,
          this.cssHeight,
          this.layout.width,
          this.layout.height,
          this.layout.residents.length,
        );
        this.backgroundDirty = true;
        this.draw();
      },
      { passive: false },
    );
    canvas.addEventListener(
      "touchstart",
      (event) => {
        event.preventDefault();
        if (event.touches.length >= 2) {
          this.pinching = true;
          this.touchId = null;
          this.tapId = null;
          this.tapMoved = true;
          this.pinchDistance = this.distance(event.touches[0], event.touches[1]);
        } else if (event.touches[0]) {
          this.pinching = false;
          this.touchId = event.touches[0].identifier;
          this.touchX = event.touches[0].clientX;
          this.touchY = event.touches[0].clientY;
          this.tapId = event.touches[0].identifier;
          this.tapMoved = false;
          this.downX = event.touches[0].clientX;
          this.downY = event.touches[0].clientY;
        }
      },
      { passive: false },
    );
    canvas.addEventListener(
      "touchmove",
      (event) => {
        event.preventDefault();
        if (this.pinching && event.touches.length >= 2) {
          this.tapMoved = true;
          const distance = this.distance(event.touches[0], event.touches[1]);
          const rect = canvas.getBoundingClientRect();
          const midX =
            (event.touches[0].clientX + event.touches[1].clientX) / 2 - rect.left;
          const midY =
            (event.touches[0].clientY + event.touches[1].clientY) / 2 - rect.top;
          if (this.pinchDistance > 0 && distance > 0) {
            this.view = zoomAt(
              this.view,
              distance / this.pinchDistance,
              midX,
              midY,
              this.cssWidth,
              this.cssHeight,
              this.layout.width,
              this.layout.height,
              this.layout.residents.length,
            );
            this.backgroundDirty = true;
            this.draw();
          }
          this.pinchDistance = distance;
          return;
        }
        const touch = this.findTouch(event.touches);
        if (!touch) return;
        const dx = touch.clientX - this.touchX;
        const dy = touch.clientY - this.touchY;
        this.touchX = touch.clientX;
        this.touchY = touch.clientY;
        if (Math.abs(touch.clientX - this.downX) > 10 || Math.abs(touch.clientY - this.downY) > 10) {
          this.tapMoved = true;
        }
        this.pan(dx, dy);
      },
      { passive: false },
    );
    const touchEnd = (event: TouchEvent): void => {
      if (event.touches.length === 0) {
        const wasTap =
          event.type === "touchend" && !this.pinching && !this.tapMoved && this.tapId !== null;
        const ended = event.changedTouches[0];
        this.pinching = false;
        this.touchId = null;
        this.tapId = null;
        this.pinchDistance = 0;
        if (wasTap && ended) this.handleTap(ended.clientX, ended.clientY);
      } else if (event.touches.length === 1) {
        this.pinching = false;
        this.touchId = event.touches[0].identifier;
        this.touchX = event.touches[0].clientX;
        this.touchY = event.touches[0].clientY;
      } else {
        this.pinchDistance = this.distance(event.touches[0], event.touches[1]);
      }
    };
    canvas.addEventListener("touchend", touchEnd);
    canvas.addEventListener("touchcancel", touchEnd);
  }
  private handleTap(clientX: number, clientY: number): void {
    if (!this.interactive) return;
    const rect = this.canvas.getBoundingClientRect();
    const worldX = (clientX - rect.left - this.view.offsetX) / this.view.scale;
    const worldY = (clientY - rect.top - this.view.offsetY) / this.view.scale;
    const targets: PickTarget[] = this.layout.residents.map((resident) => {
      const motion = this.motions.get(resident.paneId);
      return {
        paneId: resident.paneId,
        x: motion ? motion.x : resident.x,
        y: motion ? motion.y : resident.y,
        width: resident.width,
        height: resident.height,
        cellIndex: resident.cellIndex,
      };
    });
    let paneId = pickResidentAt(worldX, worldY, targets, 8 / this.view.scale);
    if (!paneId) {
      const cellIndex = hitVillaCell(worldX, worldY, this.layout.cells);
      if (cellIndex !== null) {
        const target = targets.find((entry) => entry.cellIndex === cellIndex);
        paneId = target ? target.paneId : null;
      }
    }
    if (paneId) this.detailCard.open(paneId, clientX, clientY);
    else this.detailCard.close();
  }
  private centerOnWorld(worldX: number, worldY: number): void {
    this.view = centerViewOn(
      this.view,
      worldX,
      worldY,
      this.cssWidth,
      this.cssHeight,
      this.layout.width,
      this.layout.height,
      this.layout.residents.length,
    );
    this.backgroundDirty = true;
    this.draw();
  }
  private distance(a: Touch, b: Touch): number {
    const dx = a.clientX - b.clientX;
    const dy = a.clientY - b.clientY;
    return Math.sqrt(dx * dx + dy * dy);
  }
  private findTouch(touches: TouchList): Touch | null {
    if (this.touchId === null) return touches[0] ?? null;
    for (let i = 0; i < touches.length; i += 1) {
      if (touches[i].identifier === this.touchId) return touches[i];
    }
    return null;
  }
  private pan(dx: number, dy: number): void {
    this.view = panBy(
      this.view,
      dx,
      dy,
      this.cssWidth,
      this.cssHeight,
      this.layout.width,
      this.layout.height,
      this.layout.residents.length,
    );
    this.backgroundDirty = true;
    this.draw();
  }
  private draw(): void {
    if (this.isPaused()) return;
    if (this.lastFrameTime === 0) {
      this.lastFrameTime = performance.now();
      this.render();
    }
    this.minimap.update(this.layout, this.view, this.cssWidth, this.cssHeight);
    this.requestFrame();
  }
  private render(): void {
    if (this.backgroundDirty) this.renderBackground();
    const ctx = this.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.backingWidth, this.backingHeight);
    ctx.setTransform(
      this.backingWidth / this.cssWidth,
      0,
      0,
      this.backingHeight / this.cssHeight,
      0,
      0,
    );
    ctx.imageSmoothingEnabled = true;
    const layout = this.layout;
    const highlighted = this.state.getHighlighted();
    ctx.save();
    ctx.translate(this.view.offsetX, this.view.offsetY);
    ctx.scale(this.view.scale, this.view.scale);
    const entries = layout.residents
      .map((resident) => ({ resident, motion: this.motions.get(resident.paneId) }))
      .filter((entry): entry is { resident: PlacedResident; motion: ResidentMotion } => !!entry.motion)
      .sort((a, b) => a.motion.y - b.motion.y || a.resident.plot - b.resident.plot);
    const labels: { resident: PlacedResident; motion: ResidentMotion; height: number }[] = [];
    for (const { resident, motion } of entries) {
      const sprite = residentSprite(resident, motion);
      const image = this.tintedSprite(sprite, this.sprites[sprite], resident.roof);
      if (!image) continue;
      const walk = spriteSize("walking");
      const size = sprite === "walking"
        ? { width: walk.width * (resident.height / walk.height), height: resident.height }
        : resident;
      if (!this.isVisible(motion.x, motion.y, size.width, size.height)) continue;
      const phase = this.phases.get(resident.paneId) ??
        this.phases.set(resident.paneId, residentPhase(resident.paneId)).get(resident.paneId)!;
      const pose = residentPose(resident.status, this.time, phase, motion);
      ctx.save();
      ctx.globalAlpha = pose.alpha;
      ctx.translate(motion.x + pose.dx, motion.y + pose.dy);
      if (pose.rotation) ctx.rotate(pose.rotation);
      ctx.scale(pose.flip, 1);
      ctx.drawImage(image, -size.width / 2, -size.height / 2, size.width, size.height);
      ctx.restore();
      labels.push({ resident, motion, height: size.height });
    }
    let highlightedResident: PlacedResident | null = null;
    if (highlighted) {
      const entry = entries.find((item) => item.resident.paneId === highlighted);
      if (entry) {
        highlightedResident = entry.resident;
        const motion = entry.motion;
        const padding = 8 / this.view.scale;
        ctx.globalAlpha = 1;
        ctx.strokeStyle = "#ffe066";
        ctx.lineWidth = 4 / this.view.scale;
        ctx.setLineDash([8 / this.view.scale, 5 / this.view.scale]);
        ctx.strokeRect(
          motion.x - highlightedResident.width / 2 - padding,
          motion.y - highlightedResident.height / 2 - padding,
          highlightedResident.width + padding * 2,
          highlightedResident.height + padding * 2,
        );
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
    this.drawLabels(ctx, labels, highlighted);
    if (highlightedResident) {
      const motion = this.motions.get(highlightedResident.paneId)!;
      const row = this.state.getRoster().find((entry) => entry.pane_id === highlightedResident!.paneId);
      const name = row ? resolveDisplayName(row) : highlightedResident.paneId;
      const screenX = this.view.offsetX + motion.x * this.view.scale;
      const screenY = this.view.offsetY + motion.y * this.view.scale;
      const padding = 6;
      ctx.font = "600 13px ui-monospace, SFMono-Regular, Menlo, monospace";
      const textWidth = ctx.measureText(name).width;
      const boxWidth = textWidth + 14;
      const boxHeight = 22;
      let left = screenX - boxWidth / 2;
      let top = screenY - (highlightedResident.height / 2) * this.view.scale - boxHeight - 10;
      left = Math.min(Math.max(left, padding), Math.max(padding, this.cssWidth - boxWidth - padding));
      top = Math.min(Math.max(top, padding), Math.max(padding, this.cssHeight - boxHeight - padding));
      ctx.fillStyle = "rgba(20, 28, 24, 0.9)";
      ctx.fillRect(left, top, boxWidth, boxHeight);
      ctx.strokeStyle = "#ffe066";
      ctx.lineWidth = 1;
      ctx.strokeRect(left + 0.5, top + 0.5, boxWidth - 1, boxHeight - 1);
      ctx.fillStyle = "#ffffff";
      ctx.textBaseline = "middle";
      ctx.fillText(name, left + 7, top + boxHeight / 2 + 1);
    }
    this.frames += 1;
    (this.canvas as HTMLCanvasElement & { __frames?: number }).__frames = this.frames;
  }
  private renderBackground(): void {
    if (this.scene.width !== this.backingWidth) this.scene.width = this.backingWidth;
    if (this.scene.height !== this.backingHeight) this.scene.height = this.backingHeight;
    const ctx = this.sceneCtx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#16191d";
    ctx.fillRect(0, 0, this.backingWidth, this.backingHeight);
    ctx.setTransform(
      this.backingWidth / this.cssWidth,
      0,
      0,
      this.backingHeight / this.cssHeight,
      0,
      0,
    );
    ctx.imageSmoothingEnabled = true;
    const layout = this.layout;
    ctx.save();
    ctx.translate(this.view.offsetX, this.view.offsetY);
    ctx.scale(this.view.scale, this.view.scale);
    const bg = this.background;
    if (isReady(bg)) {
      const topH = layout.height - BOTTOM_AREA;
      const srcH = bg.naturalHeight;
      const split = Math.min(BG_SPLIT_SRC_Y, srcH - 1);
      ctx.drawImage(bg, 0, 0, bg.naturalWidth, split, 0, 0, WORLD_WIDTH, topH);
      ctx.drawImage(bg, 0, split, bg.naturalWidth, srcH - split, 0, topH, WORLD_WIDTH, BOTTOM_AREA);
    }
    for (const cell of layout.cells) {
      const image = this.houses[cell.color];
      if (isReady(image)) {
        ctx.drawImage(image, cell.x, cell.y, cell.width, cell.height);
      }
    }
    for (let i = 0; i < ROOF_COLORS.length; i += 1) {
      const image = this.umbrellas[ROOF_COLORS[i]];
      if (isReady(image)) {
        ctx.drawImage(image, 120 + i * 240, layout.height - 209, UMBRELLA_W, UMBRELLA_H);
      }
    }
    ctx.restore();
    const night = this.night;
    if (night > 0) {
      ctx.fillStyle = `rgba(12, 20, 44, ${nightTintAlpha(night)})`;
      ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);
      ctx.save();
      ctx.translate(this.view.offsetX, this.view.offsetY);
      ctx.scale(this.view.scale, this.view.scale);
      const radius = HOUSE_WIDTH * 0.42;
      for (const lamp of lampPoints(layout.cells)) {
        const glow = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, radius);
        glow.addColorStop(0, `rgba(255, 220, 140, ${0.55 * night})`);
        glow.addColorStop(1, "rgba(255, 220, 140, 0)");
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(lamp.x, lamp.y, radius, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgba(255, 244, 200, ${0.95 * night})`;
        ctx.beginPath();
        ctx.arc(lamp.x, lamp.y, 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    this.backgroundDirty = false;
  }
}
