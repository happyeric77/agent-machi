import assert from "node:assert/strict";
import test from "node:test";
import {
  FADE_SECONDS,
  WALK_SPEED,
  advanceMotion,
  buildRoute,
  createMotion,
  residentPose,
  retargetMotion,
  shouldAdvanceFrame,
  syncMotions,
  walkFrame,
  type Point,
  type ResidentMotion,
} from "../src/animation.ts";
import {
  PLAZA_HEIGHT,
  ROW_GAP,
  TILE_HEIGHT,
  TILE_WIDTH,
  WORLD_WIDTH,
  layoutResort,
  villaGridHeight,
  type AgentStatus,
  type PlacedResident,
  type ResortLayout,
} from "../src/resort.ts";

function layout(statuses: AgentStatus[]): ResortLayout {
  return layoutResort(
    statuses.map((status, index) => ({ paneId: `pane-${index}`, plot: index, status })),
  );
}

function insideTile(point: Point, layout: ResortLayout, allow?: number): boolean {
  return layout.cells.some(
    (cell, index) =>
      index !== allow &&
      point.x > cell.x && point.x < cell.x + TILE_WIDTH &&
      point.y > cell.y && point.y < cell.y + TILE_HEIGHT,
  );
}

function routePolyline(from: Point, route: Point[]): Point[] {
  return [from, ...route];
}

function assertNoTileCut(
  from: Point,
  route: Point[],
  layout: ResortLayout,
  sourceCell: number,
  destCell: number,
): void {
  const points = routePolyline(from, route);
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(length / 6));
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const allow =
        i === 0 ? sourceCell :
        i === points.length - 2 ? destCell : -1;
      assert.equal(
        insideTile(point, layout, allow),
        false,
        `segment ${i} cuts a villa tile at ${point.x.toFixed(1)},${point.y.toFixed(1)}`,
      );
    }
  }
}

test("walking routes follow door, lanes, plaza and beach path without cutting villas", () => {
  const statuses: AgentStatus[] = ["working", "idle", "blocked", "done", "unknown"];
  const resort = layout(statuses);
  const byPane = new Map(resort.residents.map((resident) => [resident.paneId, resident]));
  const working = byPane.get("pane-0")!;
  const idle = byPane.get("pane-1")!;
  const blocked = byPane.get("pane-2")!;
  const done = byPane.get("pane-3")!;
  const villaBottom = villaGridHeight(resort.rows);
  const plazaY = villaBottom + 0.45 * PLAZA_HEIGHT;
  const beachTop = villaBottom + PLAZA_HEIGHT;
  const laneX = 444;

  const toBlocked = buildRoute(working, blocked, resort)!;
  assert.ok(toBlocked.length > 2);
  assert.ok(toBlocked.some((point) => Math.abs(point.x - laneX) < 0.01 && Math.abs(point.y - plazaY) < 0.01));
  assert.ok(toBlocked.some((point) => Math.abs(point.y - villaBottom) < 0.01));
  assertNoTileCut(working, toBlocked, resort, 0, -1);
  assert.deepEqual(toBlocked[toBlocked.length - 1], { x: blocked.x, y: blocked.y });

  const toDone = buildRoute(idle, done, resort)!;
  assert.ok(toDone.some((point) => Math.abs(point.x - WORLD_WIDTH / 2) < 0.01 && Math.abs(point.y - beachTop) < 0.01));
  assertNoTileCut(idle, toDone, resort, 1, -1);
  assert.deepEqual(toDone[toDone.length - 1], { x: done.x, y: done.y });

  const toIdle = buildRoute(done, idle, resort)!;
  assert.ok(toIdle.some((point) => Math.abs(point.x - WORLD_WIDTH / 2) < 0.01 && Math.abs(point.y - beachTop) < 0.01));
  assertNoTileCut(done, toIdle, resort, -1, 1);
  assert.deepEqual(toIdle[toIdle.length - 1], { x: idle.x, y: idle.y });

  const sameVilla = buildRoute(working, { ...working, status: "idle", sprite: "idle" }, resort)!;
  assert.equal(sameVilla.length, 2);
  assert.equal(sameVilla[1].x, working.x);
});

test("routes through row gaps stay out of tiles and include the horizontal lane", () => {
  const resort = layout(Array(10).fill("working"));
  const topRow = resort.residents[0];
  const done = layout(Array(10).fill("done")).residents[0];
  const dest = { ...done, paneId: topRow.paneId };
  const route = buildRoute(topRow, dest, resort)!;
  const laneY = TILE_HEIGHT + ROW_GAP / 2;
  assert.ok(route.some((point) => Math.abs(point.y - laneY) < 0.01));
  assertNoTileCut(topRow, route, resort, 0, -1);
});

test("invalid destination cell falls back to null path for fade-in", () => {
  const resort = layout(["working", "idle"]);
  const from = resort.residents[0];
  const badDest: PlacedResident = { ...resort.residents[1], cellIndex: 999 };
  assert.equal(buildRoute(from, badDest, resort), null);
  const motion = createMotion(from);
  motion.alpha = 1;
  retargetMotion(motion, badDest, resort);
  assert.equal(motion.walking, false);
  assert.equal(motion.route.length, 0);
  assert.equal(motion.alpha, 0);
  assert.equal(motion.x, badDest.x);
  assert.equal(motion.y, badDest.y);
  advanceMotion(motion, FADE_SECONDS / 2);
  assert.ok(motion.alpha > 0 && motion.alpha < 1);
  advanceMotion(motion, FADE_SECONDS);
  assert.equal(motion.alpha, 1);
});

test("state change starts a walk from the old spot; mid-walk retarget never teleports", () => {
  const moving = new Map<string, ResidentMotion>();
  const first = layout(["working", "idle"]);
  syncMotions(moving, first);
  const motion = moving.get("pane-0")!;
  assert.equal(motion.alpha, 0);
  advanceMotion(motion, FADE_SECONDS * 2);
  assert.equal(motion.alpha, 1);
  assert.equal(motion.walking, false);
  const start = { x: motion.x, y: motion.y };

  const second = layout(["done", "idle"]);
  syncMotions(moving, second);
  assert.equal(motion.walking, true);
  assert.equal(motion.x, start.x);
  assert.equal(motion.y, start.y);
  advanceMotion(motion, 0.5);
  const midpoint = { x: motion.x, y: motion.y };
  assert.ok(Math.hypot(midpoint.x - start.x, midpoint.y - start.y) > 1);

  const third = layout(["blocked", "idle"]);
  syncMotions(moving, third);
  assert.equal(motion.walking, true);
  assert.equal(motion.x, midpoint.x);
  assert.equal(motion.y, midpoint.y);
  const dest = third.residents.find((resident) => resident.paneId === "pane-0")!;
  advanceMotion(motion, 100);
  assert.equal(motion.walking, false);
  assert.equal(motion.x, dest.x);
  assert.equal(motion.y, dest.y);
});

test("multi-segment walking covers every waypoint at walk speed", () => {
  const resort = layout(["working", "done"]);
  const from = resort.residents[0];
  const dest = resort.residents[1];
  const route = buildRoute(from, dest, resort)!;
  let total = 0;
  let previous: Point = from;
  for (const point of route) {
    total += Math.hypot(point.x - previous.x, point.y - previous.y);
    previous = point;
  }
  const motion = createMotion(from);
  retargetMotion(motion, dest, resort);
  motion.alpha = 1;
  advanceMotion(motion, total / WALK_SPEED / 2);
  assert.equal(motion.walking, true);
  advanceMotion(motion, total / WALK_SPEED);
  assert.equal(motion.walking, false);
  assert.equal(motion.x, dest.x);
  assert.equal(motion.y, dest.y);
  assert.ok(route.length > 1);
});

test("two-frame walk pose alternates and fade alpha reaches one", () => {
  const resort = layout(["working"]);
  const motion = createMotion(resort.residents[0]);
  assert.equal(walkFrame(0), 0);
  assert.equal(walkFrame(60), 1);
  motion.walking = true;
  motion.distance = 0;
  const frame0 = residentPose("working", 0, 0, motion);
  motion.distance = 60;
  const frame1 = residentPose("working", 0, 0, motion);
  assert.notDeepEqual(
    { dx: frame0.dx, dy: frame0.dy },
    { dx: frame1.dx, dy: frame1.dy },
  );
  assert.equal(motion.alpha, 0);
  advanceMotion(motion, FADE_SECONDS);
  assert.equal(motion.alpha, 1);
});

test("swimmers bob, hammock residents sway, working residents stay still", () => {
  const resort = layout(["done", "idle", "working", "unknown"]);
  const make = (index: number) => {
    const motion = createMotion(resort.residents[index]);
    motion.alpha = 1;
    return motion;
  };
  const swimmer = make(0);
  const hammock = make(1);
  const worker = make(2);
  const unknown = make(3);
  const swimA = residentPose("done", 0.2, 0, swimmer);
  const swimB = residentPose("done", 1.2, 0, swimmer);
  assert.ok(Math.abs(swimA.dy - swimB.dy) > 0.1);
  assert.ok(Math.abs(swimA.dy) <= 3);
  const swayA = residentPose("idle", 0.2, 0, hammock);
  const swayB = residentPose("idle", 1.2, 0, hammock);
  assert.ok(Math.abs(swayA.dx - swayB.dx) > 0.1);
  assert.ok(Math.abs(swayA.rotation - swayB.rotation) > 0.001);
  const unknownA = residentPose("unknown", 0.2, 0, unknown);
  const unknownB = residentPose("unknown", 1.2, 0, unknown);
  assert.ok(Math.abs(unknownA.dx - unknownB.dx) > 0.1);
  const workA = residentPose("working", 0.2, 0, worker);
  const workB = residentPose("working", 1.2, 0, worker);
  assert.deepEqual(workA, workB);
});

test("layout geometry changes revalidate active routes after a new villa row appears", () => {
  const baseResidents = Array.from({ length: 10 }, (_, index) => ({
    paneId: `pane-${index}`,
    plot: index,
    status: (index === 0 ? "done" : "working") as AgentStatus,
  }));
  const first = layoutResort(baseResidents);
  const moving = new Map<string, ResidentMotion>();
  syncMotions(moving, first);
  const motion = moving.get("pane-0")!;
  assert.equal(motion.walking, false);
  motion.alpha = 1;

  const second = layoutResort([
    { ...baseResidents[0], status: "working" },
    ...baseResidents.slice(1),
  ]);
  syncMotions(moving, second);
  assert.equal(motion.walking, true);
  const oldPlazaY = villaGridHeight(second.rows) + 0.45 * PLAZA_HEIGHT;
  assert.equal(second.rows, 2);
  advanceMotion(motion, 0.2);
  const beforeGeometry = { x: motion.x, y: motion.y };

  const third = layoutResort([
    { ...baseResidents[0], status: "working" },
    ...baseResidents.slice(1),
    { paneId: "pane-10", plot: 10, status: "working" },
  ]);
  assert.equal(third.rows, 3);
  syncMotions(moving, third);
  assert.equal(motion.x, beforeGeometry.x);
  assert.equal(motion.y, beforeGeometry.y);
  const newPlazaY = villaGridHeight(third.rows) + 0.45 * PLAZA_HEIGHT;
  assert.ok(newPlazaY > oldPlazaY);
  assert.equal(
    motion.route.some((point) => Math.abs(point.x - WORLD_WIDTH / 2) < 0.01 && Math.abs(point.y - oldPlazaY) < 0.01),
    false,
  );
  assert.ok(motion.route.some((point) => Math.abs(point.y - newPlazaY) < 0.01));
  for (let i = 0; i < motion.route.length - 1; i += 1) {
    assert.equal(insideTile(motion.route[i], third), false, `stale waypoint ${i} is inside a new villa`);
  }
  advanceMotion(motion, 100);
  assert.equal(motion.walking, false);
  assert.equal(motion.x, third.residents[0].x);
  assert.equal(motion.y, third.residents[0].y);
});

test("reflow inside an unrelated new villa fades in at the destination", () => {
  const base = Array.from({ length: 10 }, (_, index) => ({
    paneId: `pane-${index}`,
    plot: index,
    status: (index === 1 ? "blocked" : "working") as AgentStatus,
  }));
  const first = layoutResort(base);
  const moving = new Map<string, ResidentMotion>();
  syncMotions(moving, first);
  const blocked = first.residents.find((resident) => resident.paneId === "pane-1")!;
  const before = moving.get("pane-1")!;
  assert.equal(before.x, blocked.x);
  assert.equal(before.y, blocked.y);

  const second = layoutResort([...base, { paneId: "pane-10", plot: 10, status: "working" }]);
  assert.equal(second.rows, 3);
  const covered = second.cells.some(
    (cell) =>
      blocked.x > cell.x && blocked.x < cell.x + TILE_WIDTH &&
      blocked.y > cell.y && blocked.y < cell.y + TILE_HEIGHT,
  );
  assert.equal(covered, true, "new row must cover the old reception position");
  syncMotions(moving, second);
  const dest = second.residents.find((resident) => resident.paneId === "pane-1")!;
  assert.equal(before.walking, false);
  assert.equal(before.route.length, 0);
  assert.equal(before.alpha, 0);
  assert.equal(before.x, dest.x);
  assert.equal(before.y, dest.y);
});

test("animation frame pacer caps at 15 fps including 66 ms intervals", () => {
  const interval = 1000 / 15;
  assert.equal(shouldAdvanceFrame(0, interval - 0.01), false);
  assert.equal(shouldAdvanceFrame(0, interval), true);
  let last = 0;
  let frames = 0;
  for (let now = 0; now <= 30000; now += 66) {
    if (shouldAdvanceFrame(last, now)) {
      frames += 1;
      last = now;
    }
  }
  assert.ok(frames <= 450, `expected at most 450 frames in 30s, got ${frames}`);
});


