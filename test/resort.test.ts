import assert from "node:assert/strict";
import test from "node:test";
import {
  BEACH_HEIGHT,
  COLUMN_GAP,
  PLAZA_HEIGHT,
  ROOF_COLORS,
  ROW_GAP,
  TILE_HEIGHT,
  TILE_WIDTH,
  WORLD_WIDTH,
  ResortState,
  clampView,
  defaultView,
  focusView,
  layoutResort,
  normalizeStatus,
  panBy,
  villaGridHeight,
  zoomAt,
  type AgentStatus,
  type ViewState,
} from "../src/resort.ts";

function residents(statuses: AgentStatus[]) {
  return statuses.map((status, index) => ({
    paneId: `pane-${index}`,
    plot: index,
    status,
  }));
}

function assertDistinct(label: string, points: { x: number; y: number; width: number; height: number }[]) {
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      const a = points[i];
      const b = points[j];
      const sameCenter = Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;
      const overlap =
        Math.abs(a.x - b.x) < (a.width + b.width) / 2 &&
        Math.abs(a.y - b.y) < (a.height + b.height) / 2;
      assert.equal(sameCenter, false, `${label}: ${i} and ${j} share a spot`);
      assert.equal(overlap, false, `${label}: ${i} and ${j} overlap`);
    }
  }
}

test("working, idle, unknown, blocked and done land in their designated places", () => {
  const layout = layoutResort([
    { paneId: "work", plot: 0, status: "working" },
    { paneId: "idle", plot: 1, status: "idle" },
    { paneId: "rest", plot: 2, status: "unknown" },
    { paneId: "ask", plot: 3, status: "blocked" },
    { paneId: "swim", plot: 4, status: "done" },
  ]);
  assert.equal(layout.rows, 2);
  assert.equal(layout.cells.length, 10);
  assert.equal(layout.height, villaGridHeight(2) + PLAZA_HEIGHT + BEACH_HEIGHT);
  const byId = new Map(layout.residents.map((resident) => [resident.paneId, resident]));

  const work = byId.get("work")!;
  assert.equal(work.sprite, "working");
  assert.equal(work.x, 0.36 * TILE_WIDTH);
  assert.equal(work.y, 0.62 * TILE_HEIGHT);

  const idle = byId.get("idle")!;
  assert.equal(idle.sprite, "idle");
  assert.equal(idle.x, TILE_WIDTH + COLUMN_GAP + 0.74 * TILE_WIDTH);
  assert.equal(idle.y, 0.62 * TILE_HEIGHT);

  const rest = byId.get("rest")!;
  assert.equal(rest.status, "unknown");
  assert.equal(rest.sprite, "unknown");
  assert.equal(rest.x, 2 * (TILE_WIDTH + COLUMN_GAP) + 0.74 * TILE_WIDTH);
  assert.equal(rest.y, 0.62 * TILE_HEIGHT);

  const ask = byId.get("ask")!;
  assert.equal(ask.sprite, "blocked");
  const receptionY = villaGridHeight(2) + 0.45 * PLAZA_HEIGHT;
  assert.ok(Math.abs(ask.x - WORLD_WIDTH / 2) < 60);
  assert.ok(Math.abs(ask.y - receptionY) < 45);

  const swim = byId.get("swim")!;
  assert.equal(swim.sprite, "done");
  assert.ok(swim.x > 0 && swim.x < WORLD_WIDTH);
  assert.ok(swim.y > villaGridHeight(2) + PLAZA_HEIGHT);

  const firstTwoDone = layoutResort([
    { paneId: "a", plot: 0, status: "done" },
    { paneId: "b", plot: 1, status: "done" },
  ]).residents;
  assert.ok(Math.abs(firstTwoDone[0].x - (WORLD_WIDTH / 2 - 520)) < 2, "first swimmer matches golden left position");
  assert.ok(Math.abs(firstTwoDone[1].x - (WORLD_WIDTH / 2 + 520)) < 2, "second swimmer matches golden right position");
});

test("all-blocked and all-done distributions stay distinct from 1 through 24", () => {
  for (const status of ["blocked", "done"] as const) {
    for (let count = 1; count <= 24; count += 1) {
      const layout = layoutResort(residents(Array(count).fill(status)));
      assertDistinct(`${status} x${count}`, layout.residents);
      for (const resident of layout.residents) {
        assert.ok(resident.x - resident.width / 2 >= 0);
        assert.ok(resident.x + resident.width / 2 <= layout.width);
        assert.ok(resident.y - resident.height / 2 >= 0);
        assert.ok(resident.y + resident.height / 2 <= layout.height);
      }
    }
  }
  const allBlocked = layoutResort(residents(Array(24).fill("blocked")));
  const plazaTop = villaGridHeight(5);
  for (const resident of allBlocked.residents) {
    assert.ok(resident.y > plazaTop && resident.y < plazaTop + PLAZA_HEIGHT);
  }
  const allDone = layoutResort(residents(Array(24).fill("done")));
  const beachTop = villaGridHeight(5) + PLAZA_HEIGHT;
  for (const resident of allDone.residents) {
    assert.ok(resident.y > beachTop && resident.y < beachTop + BEACH_HEIGHT);
  }
});

test("villa grid reserves 72px column gaps and 56px row gaps for walking lanes", () => {
  const layout = layoutResort(residents(Array(15).fill("working")));
  assert.equal(COLUMN_GAP, 72);
  assert.equal(ROW_GAP, 56);
  assert.equal(layout.rows, 3);
  assert.equal(layout.width, 5 * TILE_WIDTH + 4 * COLUMN_GAP);
  assert.equal(layout.height, villaGridHeight(3) + PLAZA_HEIGHT + BEACH_HEIGHT);
  assert.equal(layout.cells[1].x - (layout.cells[0].x + layout.cells[0].width), 72);
  assert.equal(layout.cells[5].y - (layout.cells[0].y + layout.cells[0].height), 56);
  assert.equal(layout.cells[6].x - (layout.cells[5].x + layout.cells[5].width), 72);
  assert.equal(layout.cells[6].y - (layout.cells[1].y + layout.cells[1].height), 56);
  assert.equal(layout.cells[14].x + layout.cells[14].width, layout.width);
});

test("canonical plots keep gaps and roof colors inside the five-row frame", () => {
  const layout = layoutResort([
    { paneId: "w0", plot: 0, status: "working" },
    { paneId: "i1", plot: 1, status: "idle" },
    { paneId: "b2", plot: 2, status: "blocked" },
    { paneId: "w3", plot: 3, status: "working" },
    { paneId: "d4", plot: 4, status: "done" },
    { paneId: "w5", plot: 5, status: "working" },
    { paneId: "d6", plot: 6, status: "done" },
    { paneId: "i8", plot: 8, status: "idle" },
  ]);
  assert.equal(layout.compact, false);
  assert.equal(layout.rows, 2);
  const byId = new Map(layout.residents.map((resident) => [resident.paneId, resident]));
  assert.deepEqual(
    ["w0", "i1", "w3", "w5", "i8"].map((id) => byId.get(id)!.cellIndex),
    [0, 1, 3, 5, 8],
  );
  for (const index of [2, 4, 6, 7, 9]) {
    assert.equal(layout.cells[index].color, ROOF_COLORS[index % 5]);
  }
});

test("more than 24 blocked or done residents stay at their shared destination", () => {
  for (const count of [25, 26, 30]) {
    for (const status of ["blocked", "done"] as const) {
      const layout = layoutResort(residents(Array(count).fill(status)));
      assert.equal(layout.residents.length, count);
      assertDistinct(`${status} x${count}`, layout.residents);
      const villaBottom = villaGridHeight(layout.rows);
      const top = status === "blocked" ? villaBottom : villaBottom + PLAZA_HEIGHT;
      const bottom = top + (status === "blocked" ? PLAZA_HEIGHT : BEACH_HEIGHT);
      for (const resident of layout.residents) {
        assert.ok(resident.x - resident.width / 2 >= 0);
        assert.ok(resident.x + resident.width / 2 <= layout.width);
        assert.ok(resident.y - resident.height / 2 >= 0);
        assert.ok(resident.y + resident.height / 2 <= layout.height);
        assert.ok(resident.y > top && resident.y < bottom, `${status} x${count} left its destination`);
      }
    }
  }
});

test("more than 24 residents are not all simultaneously visible by default", () => {
  const layout = layoutResort(residents(Array(25).fill("working")));
  for (const [vw, vh] of [[1280, 720], [1024, 1024], [601, 898]]) {
    const view = defaultView(vw, vh, layout.width, layout.height, 25);
    const visible = layout.residents.filter((resident) => {
      const left = view.offsetX + (resident.x - resident.width / 2) * view.scale;
      const right = view.offsetX + (resident.x + resident.width / 2) * view.scale;
      const top = view.offsetY + (resident.y - resident.height / 2) * view.scale;
      const bottom = view.offsetY + (resident.y + resident.height / 2) * view.scale;
      return left >= 0 && right <= vw && top >= 0 && bottom <= vh;
    });
    assert.ok(visible.length < 25, `${vw}x${vh} shows all 25 residents`);
  }
});

test("identical snapshots do not emit or force a redraw", () => {
  const state = new ResortState();
  const rows = [
    {
      pane_id: "same",
      name: "Same",
      agent: null,
      agent_status: "working" as const,
      status_since: "2026-12-20T00:00:00Z",
      last_change_seq: 1,
    },
  ];
  let emits = 0;
  state.onRosterChange(() => {
    emits += 1;
  });
  state.applySnapshot(rows);
  state.applySnapshot(rows);
  assert.equal(emits, 1);
  state.applySnapshot([{ ...rows[0], display_name: "Named" }]);
  assert.equal(emits, 2);
  state.applySnapshot([{ ...rows[0], display_name: null }]);
  assert.equal(emits, 3);
  assert.equal(state.getRoster()[0].display_name, null);
});

test("highlight focus moves a covered resident into the visible canvas area", () => {
  const layout = layoutResort(residents(Array(24).fill("working")));
  const vw = 601;
  const vh = 898;
  const target = layout.residents[layout.residents.length - 1];
  const panel = { left: 267, top: 12, right: 589, bottom: 886 };
  const view = defaultView(vw, vh, layout.width, layout.height, 24);
  const screenX = view.offsetX + target.x * view.scale;
  const screenY = view.offsetY + target.y * view.scale;
  assert.ok(screenX > panel.left && screenX < panel.right, "precondition: target is under the roster");
  const focused = focusView(view, target.x, target.y, vw, vh, [panel], layout.width, layout.height, 24);
  const nextX = focused.offsetX + target.x * focused.scale;
  const nextY = focused.offsetY + target.y * focused.scale;
  assert.ok(nextX >= 0 && nextX <= vw && nextY >= 0 && nextY <= vh, "target stays on screen");
  assert.ok(!(nextX > panel.left && nextX < panel.right && nextY > panel.top && nextY < panel.bottom), "target is no longer covered");
});

test("tablet bottom swimmer clears panel headers after the log collapses", () => {
  const layout = layoutResort(residents(Array(24).fill("done")));
  const target = layout.residents[3];
  const view = defaultView(601, 898, layout.width, layout.height, 24);
  const initialX = view.offsetX + target.x * view.scale;
  const initialY = view.offsetY + target.y * view.scale;
  assert.ok(initialX > 12 && initialX < 574 && initialY > 614 && initialY < 886, "precondition: swimmer starts under the expanded log");
  const headers = [
    { left: 267, top: 12, right: 589, bottom: 46 },
    { left: 12, top: 852, right: 574, bottom: 886 },
  ];
  const focused = focusView(view, target.x, target.y, 601, 898, headers, layout.width, layout.height, 24);
  const x = focused.offsetX + target.x * focused.scale;
  const y = focused.offsetY + target.y * focused.scale;
  assert.ok(x >= 0 && x <= 601 && y >= 0 && y <= 898, "target stays on screen");
  for (const panel of headers) {
    assert.ok(!(x > panel.left && x < panel.right && y > panel.top && y < panel.bottom), "target is clear of panel headers");
  }
  assert.ok(y + (target.height / 2) * focused.scale <= 852, "selected sprite clears the collapsed log header");
});

test("24 mixed residents are all distinct and visible in the fitted view", () => {
  const statuses: AgentStatus[] = Array.from({ length: 24 }, (_, i) =>
    (["working", "idle", "blocked", "done", "unknown"] as const)[i % 5],
  );
  const layout = layoutResort(residents(statuses));
  assertDistinct("mixed x24", layout.residents);
  const view = defaultView(600, 1024, layout.width, layout.height, 24);
  assert.ok(layout.width * view.scale <= 600.01);
  assert.ok(layout.height * view.scale <= 1024.01);
  const cells = new Set(layout.residents.map((r) => `${r.x.toFixed(2)},${r.y.toFixed(2)}`));
  assert.equal(cells.size, 24);
});

test("logical plots survive churn and sparse survivors compact without losing order or roof", () => {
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
  state.applySnapshot(rows.slice(26)); // remove residents 1-26
  const survivors = state.getResidents();
  assert.equal(survivors.length, 24);
  for (const resident of survivors) {
    assert.equal(resident.plot, before.get(resident.paneId));
  }
  assert.deepEqual(
    survivors.map((r) => r.paneId),
    rows.slice(26).map((r) => r.pane_id),
  );
  const layout = layoutResort(survivors);
  assert.equal(layout.rows, 5);
  assert.equal(layout.cells.length, 25);
  assert.equal(layout.residents.length, 24);
  for (let i = 0; i < layout.residents.length; i += 1) {
    const placed = layout.residents[i];
    assert.equal(placed.paneId, `p${i + 26}`);
    assert.equal(placed.cellIndex, i);
    assert.equal(placed.roof, ROOF_COLORS[placed.plot % 5]);
    assert.equal(layout.cells[i].color, placed.roof);
  }
  const view = defaultView(1280, 720, layout.width, layout.height, layout.residents.length);
  assert.ok(layout.width * view.scale <= 1280.01);
  assert.ok(layout.height * view.scale <= 720.01);
});

test("new residents fill the smallest free plot; existing plots never move", () => {
  const state = new ResortState();
  const row = (id: string, status: AgentStatus = "idle") => ({
    pane_id: id,
    name: id,
    agent: null,
    agent_status: status,
    status_since: "2026-12-20T00:00:00Z",
    last_change_seq: 0,
  });
  state.applySnapshot([row("a"), row("b"), row("c")]);
  state.applySnapshot([row("a"), row("c"), row("d")]);
  const plots = Object.fromEntries(state.getResidents().map((r) => [r.paneId, r.plot]));
  assert.deepEqual(plots, { a: 0, c: 2, d: 1 });
});

test("24 -> 25 -> 24 returns to a one-screen compact view", () => {
  const state = new ResortState();
  const row = (id: string) => ({
    pane_id: id,
    name: id,
    agent: null,
    agent_status: "working" as const,
    status_since: "2026-12-20T00:00:00Z",
    last_change_seq: 0,
  });
  const base = Array.from({ length: 24 }, (_, i) => row(`r${i}`));
  state.applySnapshot(base);
  let layout = layoutResort(state.getResidents());
  assert.equal(layout.rows, 5);
  assert.ok(layout.height * defaultView(1280, 720, layout.width, layout.height, 24).scale <= 720.01);

  state.applySnapshot([...base, row("r24")]);
  layout = layoutResort(state.getResidents());
  assert.equal(layout.rows, 5);
  const beyond = defaultView(1280, 720, layout.width, layout.height, 25);
  assert.ok(layout.width * beyond.scale > 1280, "25 residents need pan/zoom by default");
  assert.ok(layout.height * beyond.scale > 720, "25 residents are not all simultaneously visible");

  state.applySnapshot(base);
  layout = layoutResort(state.getResidents());
  const back = defaultView(1280, 720, layout.width, layout.height, 24);
  assert.ok(layout.width * back.scale <= 1280.01);
  assert.ok(layout.height * back.scale <= 720.01);
});

test("view pan and zoom stay clamped to the world and the legacy fit", () => {
  const worldW = WORLD_WIDTH;
  const worldH = villaGridHeight(2) + PLAZA_HEIGHT + BEACH_HEIGHT;
  const vw = 1280;
  const vh = 720;
  const base = defaultView(vw, vh, worldW, worldH, 8);
  assert.ok(Math.abs(base.scale - Math.min(vw / worldW, vh / worldH)) < 1e-9);
  assert.ok(base.offsetX >= 0);
  assert.ok(base.offsetY >= 0);

  const zoomed = zoomAt(base, 3, 640, 360, vw, vh, worldW, worldH, 8);
  assert.ok(zoomed.scale > base.scale);
  let panned = panBy(zoomed, 5000, 5000, vw, vh, worldW, worldH, 8);
  assert.ok(panned.offsetX <= 0 && panned.offsetY <= 0);
  assert.ok(panned.offsetX + worldW * panned.scale >= vw - 0.001);
  assert.ok(panned.offsetY + worldH * panned.scale >= vh - 0.001);
  panned = panBy(zoomed, -99999, -99999, vw, vh, worldW, worldH, 8);
  assert.ok(panned.offsetX + worldW * panned.scale >= vw - 0.001);
  assert.ok(panned.offsetY + worldH * panned.scale >= vh - 0.001);

  const zoomedOut = zoomAt(zoomed, 0.001, 100, 100, vw, vh, worldW, worldH, 8);
  assert.ok(Math.abs(zoomedOut.scale - base.scale) < 1e-9);
  const clamped = clampView(
    { scale: 999, offsetX: 99999, offsetY: -99999 },
    vw,
    vh,
    worldW,
    worldH,
    8,
  );
  assert.ok(clamped.scale <= base.scale * 32 + 1e-9);
});

test("unknown and malformed statuses normalize to unknown; highlight only existing residents", () => {
  assert.equal(normalizeStatus("working"), "working");
  assert.equal(normalizeStatus("something-else"), "unknown");
  const state = new ResortState();
  state.applySnapshot([
    {
      pane_id: "weird",
      name: "Weird",
      agent: null,
      agent_status: "something-else" as AgentStatus,
      status_since: "2026-12-20T00:00:00Z",
      last_change_seq: 0,
    },
  ]);
  assert.equal(state.getRoster()[0].agent_status, "unknown");
  assert.equal(state.highlight("missing"), false);
  assert.equal(state.highlight("weird"), true);
  assert.equal(state.getHighlighted(), "weird");
  assert.equal(state.getResidents()[0].status, "unknown");
});

test("empty resort keeps the two-row reference frame", () => {
  const layout = layoutResort([]);
  assert.equal(layout.rows, 2);
  assert.equal(layout.cells.length, 10);
  assert.equal(layout.residents.length, 0);
  for (let i = 0; i < layout.cells.length; i += 1) {
    assert.equal(layout.cells[i].color, ROOF_COLORS[i % 5]);
  }
});
