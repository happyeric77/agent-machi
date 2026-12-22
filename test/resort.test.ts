import assert from "node:assert/strict";
import test from "node:test";
import {
  HOUSE_GAP_X,
  HOUSE_HEIGHT,
  HOUSE_MARGIN_X,
  HOUSE_WIDTH,
  PLAZA_HEIGHT,
  ROOF_COLORS,
  ROW_GAP,
  WORLD_WIDTH,
  ResortState,
  clampView,
  defaultView,
  focusView,
  gridBottom,
  layoutResort,
  normalizeStatus,
  panBy,
  residentColor,
  worldHeight,
  zoomAt,
  type AgentStatus,
} from "../src/resort.ts";

function residents(statuses: AgentStatus[]) {
  return statuses.map((status, index) => ({ paneId: `pane-${index}`, plot: index, status }));
}

function assertDistinct(label: string, points: { x: number; y: number; width: number; height: number }[]) {
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const a = points[i];
      const b = points[j];
      const overlap =
        Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
        Math.abs(a.y - b.y) < (a.height + b.height) / 2;
      assert.equal(overlap, false, `${label}: ${i} and ${j} overlap`);
    }
  }
}

test("approved art direction geometry: houses in rows, lobby and beach fixed at bottom", () => {
  const layout = layoutResort(residents(["working", "idle", "unknown", "blocked", "done"]));
  assert.equal(layout.rows, 2);
  assert.equal(layout.width, 1280);
  assert.equal(layout.height, 769);
  assert.equal(layout.cells.length, 10);
  assert.equal(HOUSE_MARGIN_X, 22);
  assert.equal(layout.cells[0].x, 22);
  assert.equal(layout.cells[0].y, 187);
  assert.equal(layout.cells[0].width, 220);
  assert.equal(layout.cells[0].height, 162);
  assert.equal(layout.cells[1].x - (layout.cells[0].x + HOUSE_WIDTH), HOUSE_GAP_X);
  assert.equal(layout.cells[5].x, 22);
  assert.equal(layout.cells[5].y, 5);
  assert.equal(layout.cells[0].y - (layout.cells[5].y + HOUSE_HEIGHT), ROW_GAP);

  const byId = new Map(layout.residents.map((resident) => [resident.paneId, resident]));
  const work = byId.get("pane-0")!;
  assert.equal(work.sprite, "working");
  assert.ok(Math.abs(work.x - (22 + 0.45 * HOUSE_WIDTH)) < 0.01);
  assert.ok(Math.abs(work.y - (187 + 0.72 * HOUSE_HEIGHT)) < 0.01);
  assert.equal(work.height, 81);

  const idle = byId.get("pane-1")!;
  assert.equal(idle.sprite, "idle");
  assert.ok(Math.abs(idle.x - (276 + 0.78 * HOUSE_WIDTH)) < 0.01);
  const rest = byId.get("pane-2")!;
  assert.equal(rest.sprite, "unknown");
  assert.ok(Math.abs(rest.x - (530 + 0.78 * HOUSE_WIDTH)) < 0.01);
  assert.ok(Math.abs(rest.y - (187 + 0.72 * HOUSE_HEIGHT)) < 0.01);

  const bottom = gridBottom(2);
  const ask = byId.get("pane-3")!;
  assert.equal(ask.sprite, "blocked");
  assert.ok(Math.abs(ask.x - WORLD_WIDTH / 2) < 0.01);
  assert.ok(Math.abs(ask.y - (bottom + 0.88 * PLAZA_HEIGHT)) < 0.01);

  const swim = byId.get("pane-4")!;
  assert.equal(swim.sprite, "done");
  assert.ok(Math.abs(swim.x - (WORLD_WIDTH / 2 - 336)) < 0.01);
  assert.ok(swim.y > bottom + PLAZA_HEIGHT && swim.y < layout.height);
  for (const resident of layout.residents) {
    assert.ok(resident.x - resident.width / 2 >= 0);
    assert.ok(resident.x + resident.width / 2 <= layout.width);
    assert.ok(resident.y - resident.height / 2 >= 0);
    assert.ok(resident.y + resident.height / 2 <= layout.height);
  }
});

test("two blocked residents wait together at reception", () => {
  const layout = layoutResort(residents(["working", "idle", "blocked", "blocked", "done"]));
  const blocked = layout.residents.filter((resident) => resident.status === "blocked");
  assert.equal(blocked.length, 2);
  for (const resident of blocked) {
    assert.ok(Math.abs(resident.x - WORLD_WIDTH / 2) < 100);
    assert.equal(resident.height, 81);
  }
});

test("all-blocked and all-done stay distinct and in their zones from 1 through 24", () => {
  for (const status of ["blocked", "done"] as const) {
    for (let count = 1; count <= 24; count += 1) {
      const layout = layoutResort(residents(Array(count).fill(status)));
      assertDistinct(`${status} x${count}`, layout.residents);
      const bottom = gridBottom(layout.rows);
      for (const resident of layout.residents) {
        assert.ok(resident.x - resident.width / 2 >= 0);
        assert.ok(resident.x + resident.width / 2 <= layout.width);
        assert.ok(resident.y - resident.height / 2 >= 0);
        assert.ok(resident.y + resident.height / 2 <= layout.height);
        assert.ok(resident.y > bottom && resident.y < layout.height, `${status} left bottom area`);
        if (status === "done") {
          assert.ok(resident.y > bottom + PLAZA_HEIGHT, "done swims in the sea");
        }
      }
    }
  }
  for (const count of [25, 26, 30]) {
    for (const status of ["blocked", "done"] as const) {
      const layout = layoutResort(residents(Array(count).fill(status)));
      assertDistinct(`${status} x${count}`, layout.residents);
      for (const resident of layout.residents) {
        assert.ok(resident.x - resident.width / 2 >= 0);
        assert.ok(resident.x + resident.width / 2 <= layout.width);
        assert.ok(resident.y > gridBottom(layout.rows) && resident.y < layout.height);
      }
    }
  }
});

test("24 blocked and 24 done together keep separate slots in their zones", () => {
  for (const [blocked, done] of [[24, 24], [12, 24], [24, 12], [1, 24], [24, 1]] as const) {
    const layout = layoutResort(
      Array.from({ length: blocked + done }, (_, index) => ({
        paneId: `pane-${index}`,
        plot: index,
        status: (index < blocked ? "blocked" : "done") as AgentStatus,
      })),
    );
    assertDistinct(`blocked ${blocked} + done ${done}`, layout.residents);
    const bottom = gridBottom(layout.rows);
    for (const resident of layout.residents) {
      assert.ok(resident.y - resident.height / 2 >= bottom);
      assert.ok(resident.y + resident.height / 2 <= layout.height);
      if (resident.status === "done") assert.ok(resident.y > bottom + PLAZA_HEIGHT);
    }
  }
});

test("rows extend upward while lobby and beach anchors stay fixed from the bottom", () => {
  const two = layoutResort(residents(Array(10).fill("working")));
  const three = layoutResort(residents(Array(15).fill("working")));
  assert.equal(two.rows, 2);
  assert.equal(three.rows, 3);
  assert.equal(worldHeight(3) - worldHeight(2), HOUSE_HEIGHT + ROW_GAP);
  assert.equal(three.cells[0].y - three.height, two.cells[0].y - two.height);
  assert.equal(three.cells[5].y - three.height, two.cells[5].y - two.height);
  assert.equal(three.cells[10].y, 5);
  assert.ok(three.height > two.height);
  const blockedTwo = layoutResort(residents(Array(2).fill("blocked")));
  const blockedThree = layoutResort(residents(Array(12).fill("blocked")));
  const doneTwo = layoutResort(residents(Array(2).fill("done")));
  const doneThree = layoutResort(residents(Array(12).fill("done")));
  assert.ok(
    Math.abs((blockedTwo.residents[0].y - blockedTwo.height) - (blockedThree.residents[0].y - blockedThree.height)) < 1e-6,
  );
  assert.ok(
    Math.abs((doneTwo.residents[0].y - doneTwo.height) - (doneThree.residents[0].y - doneThree.height)) < 1e-6,
  );
});

test("canonical plots keep roof colors and compact sparse survivors with roof updates", () => {
  const state = new ResortState();
  const rows = Array.from({ length: 50 }, (_, i) => ({
    pane_id: `p${i}`,
    name: `Resident ${i}`,
    agent: "codex",
    agent_status: "working" as const,
    status_since: "2026-12-20T00:00:00Z",
    last_change_seq: i,
  }));
  state.applySnapshot(rows);
  const before = new Map(state.getResidents().map((r) => [r.paneId, r.plot]));
  state.applySnapshot(rows.slice(26));
  const survivors = state.getResidents();
  assert.equal(survivors.length, 24);
  for (const resident of survivors) assert.equal(resident.plot, before.get(resident.paneId));
  const layout = layoutResort(survivors);
  assert.equal(layout.compact, true);
  assert.equal(layout.rows, 5);
  assert.equal(layout.cells.length, 25);
  for (let i = 0; i < 24; i += 1) {
    const placed = layout.residents[i];
    assert.equal(placed.paneId, `p${i + 26}`);
    assert.equal(placed.cellIndex, i);
    assert.equal(placed.roof, ROOF_COLORS[(i + 26) % 5]);
    assert.equal(layout.cells[i].color, placed.roof);
  }
});

test("24 mixed residents fit one screen; 25 need pan or zoom", () => {
  const statuses: AgentStatus[] = Array.from({ length: 24 }, (_, i) =>
    (["working", "idle", "blocked", "done", "unknown"] as const)[i % 5],
  );
  const layout = layoutResort(residents(statuses));
  assertDistinct("mixed x24", layout.residents);
  const view = defaultView(600, 1024, layout.width, layout.height, 24);
  assert.ok(layout.width * view.scale <= 600.01);
  assert.ok(layout.height * view.scale <= 1024.01);
  const dense = layoutResort(residents(Array(25).fill("working")));
  const beyond = defaultView(1280, 720, dense.width, dense.height, 25);
  assert.ok(dense.width * beyond.scale > 1280 || dense.height * beyond.scale > 720);
});

test("view pan and zoom stay clamped to the world and the fitted base", () => {
  const worldW = WORLD_WIDTH;
  const worldH = worldHeight(2);
  const base = defaultView(1280, 720, worldW, worldH, 8);
  assert.ok(Math.abs(base.scale - Math.min(1280 / worldW, 720 / worldH)) < 1e-9);
  const zoomed = zoomAt(base, 3, 640, 360, 1280, 720, worldW, worldH, 8);
  assert.ok(zoomed.scale > base.scale);
  const panned = panBy(zoomed, 5000, 5000, 1280, 720, worldW, worldH, 8);
  assert.ok(panned.offsetX <= 0 && panned.offsetY <= 0);
  const clamped = clampView({ scale: 999, offsetX: 99999, offsetY: -99999 }, 1280, 720, worldW, worldH, 8);
  assert.ok(clamped.scale <= base.scale * 32 + 1e-9);
  const out = zoomAt(zoomed, 0.001, 100, 100, 1280, 720, worldW, worldH, 8);
  assert.ok(Math.abs(out.scale - base.scale) < 1e-9);
});

test("highlight focus moves a covered resident into the visible canvas", () => {
  const layout = layoutResort(residents(Array(24).fill("working")));
  const target = layout.residents[layout.residents.length - 1];
  const panel = { left: 267, top: 12, right: 589, bottom: 886 };
  const view = defaultView(601, 898, layout.width, layout.height, 24);
  const focused = focusView(view, target.x, target.y, 601, 898, [panel], layout.width, layout.height, 24);
  const x = focused.offsetX + target.x * focused.scale;
  const y = focused.offsetY + target.y * focused.scale;
  assert.ok(x >= 0 && x <= 601 && y >= 0 && y <= 898);
  assert.ok(!(x > panel.left && x < panel.right && y > panel.top && y < panel.bottom));
});

test("state keeps plots, suppresses identical snapshots, and normalizes statuses", () => {
  const state = new ResortState();
  const row = (id: string, status: AgentStatus = "idle") => ({
    pane_id: id,
    name: id,
    agent: null,
    agent_status: status,
    status_since: "2026-12-20T00:00:00Z",
    last_change_seq: 0,
  });
  let emits = 0;
  state.onRosterChange(() => { emits += 1; });
  state.applySnapshot([row("a"), row("b"), row("c")]);
  state.applySnapshot([row("a"), row("b"), row("c")]);
  assert.equal(emits, 1);
  state.applySnapshot([row("a"), row("c"), row("d")]);
  const plots = Object.fromEntries(state.getResidents().map((r) => [r.paneId, r.plot]));
  assert.deepEqual(plots, { a: 0, c: 2, d: 1 });
  state.applySnapshot([row("weird", "something-else" as AgentStatus)]);
  assert.equal(normalizeStatus("working"), "working");
  assert.equal(state.getRoster()[0].agent_status, "unknown");
  assert.equal(state.highlight("missing"), false);
  assert.equal(state.highlight("weird"), true);
  assert.equal(state.getHighlighted(), "weird");
});

test("empty resort keeps the two-row reference frame", () => {
  const layout = layoutResort([]);
  assert.equal(layout.rows, 2);
  assert.equal(layout.height, 769);
  assert.equal(layout.cells.length, 10);
  assert.equal(layout.residents.length, 0);
  for (let i = 0; i < layout.cells.length; i += 1) {
    assert.equal(layout.cells[i].color, ROOF_COLORS[i % 5]);
  }
});

test("resident colors are deterministic by identity, readable, and unique for 24", () => {
  const ids = Array.from({ length: 24 }, (_, index) => `pane-${index}`);
  const colors = ids.map(residentColor);
  assert.equal(new Set(colors).size, 24);
  for (const color of colors) {
    assert.match(color, /^hsl\([\d.]+ 58% 52%\)$/);
    assert.equal(residentColor(ids[0]), colors[0]);
  }
  const first = layoutResort(ids.map((paneId, plot) => ({ paneId, plot, status: "working" as AgentStatus })));
  const moved = layoutResort(ids.map((paneId, plot) => ({
    paneId, plot: (plot + 7) % 24, status: "done" as AgentStatus,
  })).reverse());
  for (const paneId of ids) {
    assert.equal(
      moved.residents.find((resident) => resident.paneId === paneId)!.color,
      residentColor(paneId),
    );
    assert.equal(
      first.residents.find((resident) => resident.paneId === paneId)!.color,
      residentColor(paneId),
    );
  }
});
