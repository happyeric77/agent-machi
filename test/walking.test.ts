import assert from "node:assert/strict";
import test from "node:test";
import {
  FADE_SECONDS,
  WALK_SPEED,
  advanceMotion,
  buildRoute,
  residentSprite,
  syncMotions,
  type ResidentMotion,
} from "../src/animation.ts";
import { layoutResort, type AgentStatus } from "../src/resort.ts";

function layout(pane0: AgentStatus, pane1: AgentStatus) {
  return layoutResort([
    { paneId: "pane-0", plot: 0, status: pane0 },
    { paneId: "pane-1", plot: 1, status: pane1 },
  ]);
}

test("walking shows the neutral walking sprite for every destination state", () => {
  const destinations: AgentStatus[] = ["working", "idle", "blocked", "done"];
  for (const destination of destinations) {
    const origin: AgentStatus = destination === "working" ? "idle" : "working";
    const motions = new Map<string, ResidentMotion>();
    const before = layout(origin, "done");
    syncMotions(motions, before);
    const motion = motions.get("pane-0")!;
    advanceMotion(motion, FADE_SECONDS * 2);
    const originResident = before.residents.find((r) => r.paneId === "pane-0")!;
    assert.equal(residentSprite(originResident, motion), originResident.sprite);

    const after = layout(destination, "done");
    syncMotions(motions, after);
    const destinationResident = after.residents.find((r) => r.paneId === "pane-0")!;
    assert.equal(motion.walking, true);
    assert.equal(
      residentSprite(destinationResident, motion),
      originResident.sprite,
      `${destination}: origin state sprite stays until departure`,
    );
    assert.notEqual(destinationResident.sprite, "walking");

    advanceMotion(motion, 0.05);
    assert.equal(motion.walking, true);
    assert.equal(
      residentSprite(destinationResident, motion),
      "walking",
      `${destination}: transit renders walking pose`,
    );

    advanceMotion(motion, 100);
    assert.equal(motion.walking, false);
    assert.equal(
      residentSprite(destinationResident, motion),
      destinationResident.sprite,
      `${destination}: arrival restores destination state sprite`,
    );
  }
});

test("a full villa-to-sea walk completes within a few seconds", () => {
  const residents = Array.from({ length: 10 }, (_, index) => ({
    paneId: `pane-${index}`,
    plot: index,
    status: (index === 0 ? "working" : index === 1 ? "done" : "working") as AgentStatus,
  }));
  const resort = layoutResort(residents);
  const from = resort.residents.find((r) => r.paneId === "pane-0")!;
  const dest = resort.residents.find((r) => r.paneId === "pane-1")!;
  const route = buildRoute(from, dest, resort)!;
  let total = 0;
  let previous = from;
  for (const point of route) {
    total += Math.hypot(point.x - previous.x, point.y - previous.y);
    previous = point;
  }
  const seconds = total / WALK_SPEED;
  assert.ok(seconds <= 4, `villa-to-sea walk took ${seconds.toFixed(2)}s at ${WALK_SPEED}px/s`);
});
