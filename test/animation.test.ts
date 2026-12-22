import assert from "node:assert/strict";
import test from "node:test";
import {
  FADE_SECONDS,
  WALK_SPEED,
  WALK_STRIDE,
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
  HOUSE_HEIGHT,
  HOUSE_WIDTH,
  PLAZA_HEIGHT,
  ROW_GAP,
  WORLD_WIDTH,
  gridBottom,
  layoutResort,
  type AgentStatus,
  type PlacedResident,
  type ResortLayout,
} from "../src/resort.ts";

function layout(statuses: AgentStatus[]): ResortLayout {
  return layoutResort(
    statuses.map((status, index) => ({ paneId: `pane-${index}`, plot: index, status })),
  );
}

function insideHouse(point: Point, layout: ResortLayout, allow?: number): boolean {
  return layout.cells.some(
    (cell, index) =>
      index !== allow &&
      point.x > cell.x && point.x < cell.x + HOUSE_WIDTH &&
      point.y > cell.y && point.y < cell.y + HOUSE_HEIGHT,
  );
}

function assertNoHouseCut(
  from: Point,
  route: Point[],
  layout: ResortLayout,
  sourceCell: number,
  destCell: number,
): void {
  const points = [from, ...route];
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.ceil(length / 6));
    for (let step = 0; step <= steps; step += 1) {
      const t = step / steps;
      const point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      const allow = i === 0 ? sourceCell : i === points.length - 2 ? destCell : -1;
      assert.equal(
        insideHouse(point, layout, allow),
        false,
        `segment ${i} cuts a house at ${point.x.toFixed(1)},${point.y.toFixed(1)}`,
      );
    }
  }
}

test("walking routes follow house door, lane gaps, lobby and beach without cutting houses", () => {
  const resort = layout(["working", "idle", "blocked", "done", "unknown"]);
  const byPane = new Map(resort.residents.map((resident) => [resident.paneId, resident]));
  const working = byPane.get("pane-0")!;
  const idle = byPane.get("pane-1")!;
  const blocked = byPane.get("pane-2")!;
  const done = byPane.get("pane-3")!;
  const bottom = gridBottom(2);
  const plazaY = bottom + 0.88 * PLAZA_HEIGHT;
  const beachTop = bottom + PLAZA_HEIGHT;
  const laneX = 22 + HOUSE_WIDTH + 17;

  const toBlocked = buildRoute(working, blocked, resort)!;
  assert.ok(toBlocked.some((point) => Math.abs(point.x - laneX) < 0.01 && Math.abs(point.y - plazaY) < 0.01));
  assert.ok(toBlocked.some((point) => Math.abs(point.y - bottom) < 0.01));
  assertNoHouseCut(working, toBlocked, resort, 0, -1);
  assert.deepEqual(toBlocked[toBlocked.length - 1], { x: blocked.x, y: blocked.y });

  const toDone = buildRoute(idle, done, resort)!;
  assert.ok(toDone.some((point) => Math.abs(point.x - WORLD_WIDTH / 2) < 0.01 && Math.abs(point.y - beachTop) < 0.01));
  assertNoHouseCut(idle, toDone, resort, 1, -1);
  assert.deepEqual(toDone[toDone.length - 1], { x: done.x, y: done.y });

  const toIdle = buildRoute(done, idle, resort)!;
  assert.ok(toIdle.some((point) => Math.abs(point.x - WORLD_WIDTH / 2) < 0.01 && Math.abs(point.y - beachTop) < 0.01));
  assertNoHouseCut(done, toIdle, resort, -1, 1);
  assert.deepEqual(toIdle[toIdle.length - 1], { x: idle.x, y: idle.y });

  const sameHouse = buildRoute(working, { ...working, status: "idle", sprite: "idle" }, resort)!;
  assert.equal(sameHouse.length, 2);
  assert.equal(sameHouse[1].x, working.x);
});

test("routes from an upper row use the row gap without entering houses", () => {
  const resort = layout(Array(10).fill("working"));
  const topRow = resort.residents[5];
  const done = layout(Array(10).fill("done")).residents[0];
  const dest = { ...done, paneId: topRow.paneId };
  const route = buildRoute(topRow, dest, resort)!;
  const laneY = gridBottom(2) - HOUSE_HEIGHT - ROW_GAP / 2;
  assert.ok(route.some((point) => Math.abs(point.y - laneY) < 0.01));
  assertNoHouseCut(topRow, route, resort, 5, -1);
});

test("invalid destination cell falls back to null path and fades in", () => {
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
  advanceMotion(motion, FADE_SECONDS / 2);
  assert.ok(motion.alpha > 0 && motion.alpha < 1);
  advanceMotion(motion, FADE_SECONDS);
  assert.equal(motion.alpha, 1);
});

test("state changes walk from the old spot and mid-walk retarget never teleports", () => {
  const moving = new Map<string, ResidentMotion>();
  syncMotions(moving, layout(["working", "idle"]));
  const motion = moving.get("pane-0")!;
  motion.alpha = 1;
  const start = { x: motion.x, y: motion.y };

  syncMotions(moving, layout(["done", "idle"]));
  assert.equal(motion.walking, true);
  assert.equal(motion.x, start.x);
  assert.equal(motion.y, start.y);
  advanceMotion(motion, 0.2);
  const midpoint = { x: motion.x, y: motion.y };
  assert.ok(Math.hypot(midpoint.x - start.x, midpoint.y - start.y) > 1);

  const third = layout(["blocked", "idle"]);
  syncMotions(moving, third);
  assert.equal(motion.walking, true);
  assert.equal(motion.x, midpoint.x);
  assert.equal(motion.y, midpoint.y);
  const dest = third.residents[0];
  advanceMotion(motion, 100);
  assert.equal(motion.walking, false);
  assert.equal(motion.x, dest.x);
  assert.equal(motion.y, dest.y);
});

test("multi-segment walking covers every waypoint at walk speed and fps stays capped at 15", () => {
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
  assert.ok(frames <= 450);
});

test("walk pose alternates, swimmers bob, hammocks sway, and workers stay still", () => {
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
  const swayA = residentPose("idle", 0.2, 0, hammock);
  const swayB = residentPose("idle", 1.2, 0, hammock);
  assert.ok(Math.abs(swayA.dx - swayB.dx) > 0.1);
  assert.ok(Math.abs(swayA.rotation - swayB.rotation) > 0.001);
  const unknownA = residentPose("unknown", 0.2, 0, unknown);
  const unknownB = residentPose("unknown", 1.2, 0, unknown);
  assert.ok(Math.abs(unknownA.dx - unknownB.dx) > 0.1);
  assert.deepEqual(residentPose("working", 0.2, 0, worker), residentPose("working", 1.2, 0, worker));
  assert.equal(walkFrame(0), 0);
  assert.equal(walkFrame(WALK_STRIDE), 1);
  assert.equal(walkFrame(WALK_STRIDE * 2), 0);
  const motion = createMotion(resort.residents[2]);
  assert.equal(motion.alpha, 0);
  advanceMotion(motion, FADE_SECONDS);
  assert.equal(motion.alpha, 1);
});

test("a new row revalidates an active route without teleporting", () => {
  const base = Array.from({ length: 10 }, (_, index) => ({
    paneId: `pane-${index}`,
    plot: index,
    status: (index === 0 ? "done" : "working") as AgentStatus,
  }));
  const secondInput = base.map((row, index) =>
    index === 0 ? { ...row, status: "working" as AgentStatus } : row,
  );
  const then = layoutResort(secondInput);
  const moving = new Map<string, ResidentMotion>();
  syncMotions(moving, layoutResort(base));
  const motion = moving.get("pane-0")!;
  motion.alpha = 1;
  syncMotions(moving, then);
  assert.equal(motion.walking, true);
  advanceMotion(motion, 0.2);
  const before = { x: motion.x, y: motion.y };
  const oldPlazaY = gridBottom(2) + 0.88 * PLAZA_HEIGHT;
  const third = layoutResort([
    ...secondInput,
    { paneId: "pane-10", plot: 10, status: "working" as AgentStatus },
  ]);
  assert.equal(third.rows, 3);
  syncMotions(moving, third);
  assert.equal(motion.x, before.x);
  assert.equal(motion.y, before.y);
  const newPlazaY = gridBottom(3) + 0.88 * PLAZA_HEIGHT;
  assert.ok(newPlazaY > oldPlazaY);
  assert.equal(
    motion.route.some((point) => Math.abs(point.y - oldPlazaY) < 0.01),
    false,
  );
  assert.ok(motion.route.some((point) => Math.abs(point.y - newPlazaY) < 0.01));
  for (let i = 0; i < motion.route.length - 1; i += 1) {
    assert.equal(insideHouse(motion.route[i], third), false, `stale waypoint ${i}`);
  }
  advanceMotion(motion, 100);
  assert.equal(motion.walking, false);
  assert.equal(motion.x, third.residents[0].x);
  assert.equal(motion.y, third.residents[0].y);
});
