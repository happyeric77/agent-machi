import assert from "node:assert/strict";
import test from "node:test";
import { lampPoints, nightAmount, nightTintAlpha } from "../src/daynight.ts";
import {
  centerViewOn,
  hitVillaCell,
  minimapToWorld,
  minimapSize,
  pickResidentAt,
  residentDetail,
  shouldShowMinimap,
  viewportWorldRect,
  worldToMinimap,
  type PickTarget,
} from "../src/interaction.ts";
import {
  ResortState,
  defaultView,
  layoutResort,
  zoomAt,
  type AgentRow,
  type AgentStatus,
} from "../src/resort.ts";

test("day/night cycle is smooth by local hour and lamps sit inside villas", () => {
  const at = (hour: number, minute = 0) => new Date(2026, 11, 21, hour, minute, 0);
  assert.equal(nightAmount(at(12)), 0);
  assert.equal(nightAmount(at(7)), 0);
  assert.equal(nightAmount(at(18)), 0);
  assert.equal(nightAmount(at(20)), 1);
  assert.equal(nightAmount(at(23)), 1);
  assert.equal(nightAmount(at(4, 59)), 1);
  assert.equal(nightAmount(at(5)), 1);
  assert.equal(nightAmount(at(6)), 0.5);
  assert.equal(nightAmount(at(7)), 0);
  assert.equal(nightAmount(at(19)), 0.5);
  const dusk = nightAmount(at(18, 30));
  assert.ok(dusk > 0 && dusk < nightAmount(at(19, 30)));
  assert.equal(nightTintAlpha(0), 0);
  assert.ok(nightTintAlpha(1) > 0.4);
  const layout = layoutResort([
    { paneId: "p0", plot: 0, status: "working" },
    { paneId: "p1", plot: 1, status: "idle" },
  ]);
  const lamps = lampPoints(layout.cells);
  assert.equal(lamps.length, layout.cells.length);
  lamps.forEach((lamp, index) => {
    const cell = layout.cells[index];
    assert.ok(lamp.x > cell.x && lamp.x < cell.x + cell.width);
    assert.ok(lamp.y > cell.y && lamp.y < cell.y + cell.height);
  });
});

test("detail fields use existing snapshot data and tolerate missing fields", () => {
  const full: AgentRow = {
    pane_id: "pane-1",
    name: "Ada",
    display_name: "Ada · codex",
    terminal_title_stripped: "Fix the resort lamps",
    agent: "codex",
    agent_status: "working",
    status_since: "2026-12-21T10:00:00Z",
    last_change_seq: 3,
  };
  assert.deepEqual(residentDetail(full), {
    name: "Ada · codex",
    state: "working",
    title: "Fix the resort lamps",
    agent: "codex",
  });
  const sparse: AgentRow = {
    pane_id: "pane-2",
    name: null,
    agent: null,
    agent_status: "idle",
    status_since: "",
    last_change_seq: 0,
  };
  assert.deepEqual(residentDetail(sparse), {
    name: "pane-2",
    state: "idle",
    title: "",
    agent: "",
  });
});

test("clicking a resident or villa resolves to its pane id", () => {
  const layout = layoutResort([
    { paneId: "p0", plot: 0, status: "working" },
    { paneId: "p1", plot: 1, status: "blocked" },
  ]);
  const targets: PickTarget[] = layout.residents.map((resident) => ({
    paneId: resident.paneId,
    x: resident.x,
    y: resident.y,
    width: resident.width,
    height: resident.height,
    cellIndex: resident.cellIndex,
  }));
  const working = targets.find((target) => target.paneId === "p0")!;
  assert.equal(pickResidentAt(working.x, working.y, targets), "p0");
  assert.equal(pickResidentAt(working.x + working.width / 2 + 4, working.y, targets, 8), "p0");
  assert.equal(pickResidentAt(0, 0, targets), null);
  const cellIndex = hitVillaCell(
    layout.cells[1].x + 4,
    layout.cells[1].y + 4,
    layout.cells,
  );
  assert.equal(cellIndex, 1);
  const byVilla = targets.find((target) => target.cellIndex === cellIndex);
  assert.equal(byVilla?.paneId, "p1");
  assert.equal(hitVillaCell(-20, -20, layout.cells), null);
});

test("minimap appears beyond 24 or when zoomed past the viewport", () => {
  const layout = layoutResort(
    Array.from({ length: 8 }, (_, index) => ({
      paneId: `p${index}`,
      plot: index,
      status: "working" as AgentStatus,
    })),
  );
  const fit = defaultView(1280, 720, layout.width, layout.height, 8);
  assert.equal(shouldShowMinimap(fit, 1280, 720, layout.width, layout.height, 8), false);
  const zoomed = zoomAt(fit, 2, 640, 360, 1280, 720, layout.width, layout.height, 8);
  assert.equal(shouldShowMinimap(zoomed, 1280, 720, layout.width, layout.height, 8), true);
  assert.equal(shouldShowMinimap(fit, 1280, 720, layout.width, layout.height, 25), true);
  const size = minimapSize(layout.width, layout.height);
  assert.equal(size.width, 180);
  assert.ok(Math.abs(size.height - (180 * layout.height) / layout.width) < 1);
});

test("minimap maps clicks to world points and pans the view", () => {
  const worldW = 1280;
  const worldH = 769;
  const size = minimapSize(worldW, worldH);
  const point = worldToMinimap(640, 400, worldW, worldH, size.width, size.height);
  const back = minimapToWorld(point.x, point.y, size.width, size.height, worldW, worldH);
  assert.ok(Math.abs(back.x - 640) < 0.001);
  assert.ok(Math.abs(back.y - 400) < 0.001);
  const clamped = minimapToWorld(-50, 9999, size.width, size.height, worldW, worldH);
  assert.deepEqual(clamped, { x: 0, y: worldH });
  const layout = layoutResort(
    Array.from({ length: 25 }, (_, index) => ({
      paneId: `p${index}`,
      plot: index,
      status: "blocked" as AgentStatus,
    })),
  );
  const base = defaultView(1280, 720, layout.width, layout.height, 25);
  const rect = viewportWorldRect(base, 1280, 720, layout.width, layout.height);
  assert.ok(rect.width > 0 && rect.height > 0);
  assert.ok(rect.x >= 0 && rect.y >= 0);
  assert.ok(rect.x + rect.width <= layout.width + 0.001);
  assert.ok(rect.y + rect.height <= layout.height + 0.001);
  const centered = centerViewOn(base, 640, layout.height / 2, 1280, 720, layout.width, layout.height, 25);
  const screenY = centered.offsetY + (layout.height / 2) * centered.scale;
  assert.ok(Math.abs(screenY - 360) < 0.001);
  const edge = centerViewOn(base, 0, 0, 1280, 720, layout.width, layout.height, 25);
  assert.ok(edge.offsetX <= 0 && edge.offsetY <= 0);
});

test("state keeps detail row available while roster changes", () => {
  const state = new ResortState();
  state.applySnapshot([
    {
      pane_id: "p1",
      name: "Ada",
      agent: "codex",
      agent_status: "working",
      status_since: "2026-12-21T10:00:00Z",
      last_change_seq: 0,
    },
  ]);
  assert.equal(residentDetail(state.getRoster()[0]).name, "Ada");
  state.applyEvent({
    source: "test",
    pane_id: "p1",
    name: "Ada",
    agent: "codex",
    status: "blocked",
    at: "2026-12-21T10:05:00Z",
  });
  assert.equal(residentDetail(state.getRoster()[0]).state, "blocked");
});
