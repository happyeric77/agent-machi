import assert from "node:assert/strict";
import test from "node:test";
import { resolveDisplayName, truncateLabel } from "../src/display.ts";
import { ROOF_COLORS, ROOF_TINTS } from "../src/resort.ts";

test("resident labels use only the resolved name and truncate to fit", () => {
  assert.equal(resolveDisplayName({ pane_id: "p1", display_name: "agent-machi" }), "agent-machi");
  const measure = (text: string) => text.length * 6;
  assert.equal(truncateLabel("short", 60, measure), "short");
  assert.equal(truncateLabel("a-very-long-project-name", 60, measure), "a-very-lo…");
  assert.equal(truncateLabel("long", 1, measure), "…");
});

test("each roof color maps to a distinct tint", () => {
  assert.deepEqual(Object.keys(ROOF_TINTS), [...ROOF_COLORS]);
  assert.equal(new Set(Object.values(ROOF_TINTS)).size, ROOF_COLORS.length);
});

test("labels clamp inside the scene and avoid neighbors", async () => {
  const { placeLabel } = await import("../src/display.ts");
  const scene = { width: 200, height: 100 };
  const first = placeLabel({ left: -20, top: -10, width: 80, height: 14 }, scene, []);
  assert.deepEqual(first, { left: 2, top: 2, width: 80, height: 14 });
  const second = placeLabel({ left: 2, top: 2, width: 80, height: 14 }, scene, [first]);
  assert.notEqual(second.top, first.top);
  assert.ok(second.top >= 2 && second.top + 14 <= 98);
});
