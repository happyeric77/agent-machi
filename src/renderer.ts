import beachStrip from "../assets/resort/beach-strip.png";
import pathHorizontal from "../assets/resort/path-horizontal.png";
import pathVertical from "../assets/resort/path-vertical.png";
import plazaStrip from "../assets/resort/plaza-strip.png";
import residentBlocked from "../assets/resort/resident-blocked.png";
import residentDone from "../assets/resort/resident-done.png";
import residentIdle from "../assets/resort/resident-idle.png";
import residentUnknown from "../assets/resort/resident-unknown.png";
import residentWalking from "../assets/resort/resident-walking.png";
import residentWorking from "../assets/resort/resident-working.png";
import villaGreen from "../assets/resort/villa-green.png";
import villaPurple from "../assets/resort/villa-purple.png";
import villaRed from "../assets/resort/villa-red.png";
import villaTeal from "../assets/resort/villa-teal.png";
import villaYellow from "../assets/resort/villa-yellow.png";
import {
  FRAME_INTERVAL_MS,
  WAVE_SPEED,
  advanceMotion,
  residentPhase,
  residentPose,
  residentSprite,
  shouldAdvanceFrame,
  syncMotions,
  type ResidentMotion,
} from "./animation.ts";
import { resolveDisplayName } from "./display.ts";
import {
  BEACH_HEIGHT,
  COLUMN_GAP,
  COLS,
  PLAZA_HEIGHT,
  ROW_GAP,
  TILE_HEIGHT,
  TILE_WIDTH,
  WORLD_WIDTH,
  defaultView,
  focusView,
  layoutResort,
  panBy,
  spriteSize,
  villaGridHeight,
  zoomAt,
  type PlacedResident,
  type ResortLayout,
  type ResortState,
  type RoofColor,
  type ScreenRect,
  type SpriteName,
  type ViewState,
} from "./resort.ts";

const ROOF_URLS: Record<RoofColor, string> = {
  teal: villaTeal,
  red: villaRed,
  yellow: villaYellow,
  purple: villaPurple,
  green: villaGreen,
};

const SPRITE_URLS: Record<SpriteName, string> = {
  working: residentWorking,
  idle: residentIdle,
  blocked: residentBlocked,
  done: residentDone,
  unknown: residentUnknown,
  walking: residentWalking,
};

function isReady(image: HTMLImageElement | undefined): image is HTMLImageElement {
  return !!image && image.complete && image.naturalWidth > 0;
}

function layoutKey(layout: ResortLayout): string {
  return `${layout.rows}:${layout.compact}:${layout.residents.length}:${layout.height}`;
}

export class ResortRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly roofs: Partial<Record<RoofColor, HTMLImageElement>> = {};
  private readonly sprites: Partial<Record<SpriteName, HTMLImageElement>> = {};
  private readonly stripImages: {
    plaza?: HTMLImageElement;
    beach?: HTMLImageElement;
    pathVertical?: HTMLImageElement;
    pathHorizontal?: HTMLImageElement;
  } = {};
  private readyAssets = 0;
  private readonly totalAssets =
    Object.keys(ROOF_URLS).length + Object.keys(SPRITE_URLS).length + 4;
  private cssWidth = 1;
  private cssHeight = 1;
  private backingWidth = 1;
  private backingHeight = 1;
  private readonly scene: HTMLCanvasElement;
  private readonly sceneCtx: CanvasRenderingContext2D;
  private backgroundDirty = true;
  private waveTile: HTMLCanvasElement | null = null;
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
  constructor(
    parent: HTMLElement,
    private readonly state: ResortState,
    private readonly hint: HTMLElement | null = null,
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
    this.advance(dt);
    this.render();
    this.requestFrame();
  };
  private advance(dt: number): void {
    for (const motion of this.motions.values()) advanceMotion(motion, dt);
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
    for (const color of Object.keys(ROOF_URLS) as RoofColor[]) {
      this.loadImage(ROOF_URLS[color], loaded, (image) => {
        this.roofs[color] = image;
      });
    }
    for (const sprite of Object.keys(SPRITE_URLS) as SpriteName[]) {
      this.loadImage(SPRITE_URLS[sprite], loaded, (image) => {
        this.sprites[sprite] = image;
      });
    }
    this.loadImage(plazaStrip, loaded, (image) => {
      this.stripImages.plaza = image;
    });
    this.loadImage(beachStrip, loaded, (image) => {
      this.stripImages.beach = image;
    });
    this.loadImage(pathVertical, loaded, (image) => {
      this.stripImages.pathVertical = image;
    });
    this.loadImage(pathHorizontal, loaded, (image) => {
      this.stripImages.pathHorizontal = image;
    });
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
      this.dragX = event.clientX;
      this.dragY = event.clientY;
      canvas.classList.add("is-dragging");
      event.preventDefault();
    });
    window.addEventListener("mousemove", (event) => {
      if (!this.dragging) return;
      const dx = event.clientX - this.dragX;
      const dy = event.clientY - this.dragY;
      this.dragX = event.clientX;
      this.dragY = event.clientY;
      this.pan(dx, dy);
    });
    window.addEventListener("mouseup", () => {
      this.dragging = false;
      canvas.classList.remove("is-dragging");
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
          this.pinchDistance = this.distance(event.touches[0], event.touches[1]);
        } else if (event.touches[0]) {
          this.pinching = false;
          this.touchId = event.touches[0].identifier;
          this.touchX = event.touches[0].clientX;
          this.touchY = event.touches[0].clientY;
        }
      },
      { passive: false },
    );
    canvas.addEventListener(
      "touchmove",
      (event) => {
        event.preventDefault();
        if (this.pinching && event.touches.length >= 2) {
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
        this.pan(dx, dy);
      },
      { passive: false },
    );
    const touchEnd = (event: TouchEvent): void => {
      if (event.touches.length === 0) {
        this.pinching = false;
        this.touchId = null;
        this.pinchDistance = 0;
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
    ctx.imageSmoothingEnabled = false;
    const layout = this.layout;
    const villaBottom = villaGridHeight(layout.rows);
    const plazaTop = villaBottom;
    const beachTop = plazaTop + PLAZA_HEIGHT;
    const highlighted = this.state.getHighlighted();
    ctx.save();
    ctx.translate(this.view.offsetX, this.view.offsetY);
    ctx.scale(this.view.scale, this.view.scale);
    this.drawWaves(beachTop);
    const entries = layout.residents
      .map((resident) => ({ resident, motion: this.motions.get(resident.paneId) }))
      .filter((entry): entry is { resident: PlacedResident; motion: ResidentMotion } => !!entry.motion)
      .sort((a, b) => a.motion.y - b.motion.y || a.resident.plot - b.resident.plot);
    for (const { resident, motion } of entries) {
      const sprite = residentSprite(resident, motion);
      const image = this.sprites[sprite];
      if (!isReady(image)) continue;
      const size = sprite === "walking" ? spriteSize(sprite) : resident;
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
    ctx.imageSmoothingEnabled = false;
    const layout = this.layout;
    const villaBottom = villaGridHeight(layout.rows);
    const plazaTop = villaBottom;
    const beachTop = plazaTop + PLAZA_HEIGHT;
    ctx.save();
    ctx.translate(this.view.offsetX, this.view.offsetY);
    ctx.scale(this.view.scale, this.view.scale);
    this.drawPaths(ctx, layout.rows, villaBottom);
    for (const cell of layout.cells) {
      const image = this.roofs[cell.color];
      if (isReady(image)) {
        ctx.drawImage(image, cell.x, cell.y, TILE_WIDTH, TILE_HEIGHT);
      }
    }
    if (isReady(this.stripImages.plaza)) {
      ctx.drawImage(this.stripImages.plaza, 0, plazaTop, WORLD_WIDTH, PLAZA_HEIGHT);
    }
    if (isReady(this.stripImages.beach)) {
      ctx.drawImage(this.stripImages.beach, 0, beachTop, WORLD_WIDTH, BEACH_HEIGHT);
    }
    ctx.restore();
    this.backgroundDirty = false;
  }
  private drawWaves(beachTop: number): void {
    const beach = this.stripImages.beach;
    if (!isReady(beach)) return;
    if (!this.waveTile) {
      const SW = 320;
      const SH = 18;
      const tile = document.createElement("canvas");
      tile.width = SW * 2;
      tile.height = SH;
      const tileCtx = tile.getContext("2d");
      if (!tileCtx) return;
      tileCtx.imageSmoothingEnabled = false;
      tileCtx.drawImage(beach, 150, 168, SW, SH, 0, 0, SW, SH);
      tileCtx.save();
      tileCtx.translate(SW * 2, 0);
      tileCtx.scale(-1, 1);
      tileCtx.drawImage(beach, 150, 168, SW, SH, 0, 0, SW, SH);
      tileCtx.restore();
      this.waveTile = tile;
    }
    const worldY = beachTop + (BEACH_HEIGHT * 168) / 186;
    const worldH = (BEACH_HEIGHT * 18) / 186;
    if (!this.isVisible(WORLD_WIDTH / 2, worldY + worldH / 2, WORLD_WIDTH, worldH)) return;
    const tileWorldW = (WORLD_WIDTH * 640) / 1024;
    const offset = (this.time * WAVE_SPEED) % tileWorldW;
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, worldY, WORLD_WIDTH, worldH);
    ctx.clip();
    for (let x = -offset; x < WORLD_WIDTH; x += tileWorldW) {
      ctx.drawImage(this.waveTile, x, worldY, tileWorldW, worldH);
    }
    ctx.restore();
  }

  private drawPaths(ctx: CanvasRenderingContext2D, rows: number, villaBottom: number): void {
    const horizontal = this.stripImages.pathHorizontal;
    if (isReady(horizontal)) {
      const size = ROW_GAP;
      for (let row = 0; row < rows - 1; row += 1) {
        const top = row * (TILE_HEIGHT + ROW_GAP) + TILE_HEIGHT;
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, top, WORLD_WIDTH, ROW_GAP);
        ctx.clip();
        for (let x = 0; x < WORLD_WIDTH; x += size) {
          ctx.drawImage(horizontal, 60, 0, 80, 80, x, top, size, size);
        }
        ctx.restore();
      }
    }
    const vertical = this.stripImages.pathVertical;
    if (isReady(vertical)) {
      const size = COLUMN_GAP;
      for (let col = 0; col < COLS - 1; col += 1) {
        const left = col * (TILE_WIDTH + COLUMN_GAP) + TILE_WIDTH;
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, 0, COLUMN_GAP, villaBottom);
        ctx.clip();
        for (let y = 0; y < villaBottom; y += size) {
          ctx.drawImage(vertical, 0, 60, 80, 80, left, y, size, size);
        }
        ctx.restore();
      }
    }
  }
}
