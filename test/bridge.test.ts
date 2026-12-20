import assert from "node:assert/strict";
import test from "node:test";
import { startBridge } from "../src/bridge.ts";
import { ResortState, type AgentRow } from "../src/resort.ts";

test("a late superseded snapshot cannot resurrect a removed resident", async () => {
  const row: AgentRow = {
    pane_id: "late",
    name: "Late",
    agent: null,
    agent_status: "working",
    status_since: "2026-12-20T00:00:00Z",
    last_change_seq: 1,
  };
  let resolveFirst!: (response: unknown) => void;
  const first = new Promise((resolve) => {
    resolveFirst = resolve;
  });
  let calls = 0;
  const fetchMock = () => {
    calls += 1;
    if (calls === 1) return first;
    return Promise.resolve({ ok: true, json: async () => [] });
  };
  const savedFetch = globalThis.fetch;
  const savedEventSource = globalThis.EventSource;
  const savedSetInterval = globalThis.setInterval;
  let source: { onopen?: () => void; onerror?: () => void; onmessage?: (event: { data: string }) => void } | null = null;
  class FakeEventSource {
    onopen?: () => void;
    onerror?: () => void;
    onmessage?: (event: { data: string }) => void;
    constructor() {
      source = this;
    }
  }
  (globalThis as unknown as { fetch: unknown }).fetch = fetchMock;
  (globalThis as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
  (globalThis as unknown as { setInterval: unknown }).setInterval = () => 0;
  try {
    const state = new ResortState();
    const status = { dataset: {} as Record<string, string>, textContent: "" };
    startBridge(state, "", status as unknown as HTMLElement);
    source!.onopen!();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(state.getRoster().length, 0);
    resolveFirst({ ok: true, json: async () => [row] });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(state.getRoster().length, 0, "late snapshot is ignored");
    assert.equal(status.textContent, "bridge: connected");
    assert.equal(status.dataset.state, "online");
  } finally {
    (globalThis as unknown as { fetch: unknown }).fetch = savedFetch;
    (globalThis as unknown as { EventSource: unknown }).EventSource = savedEventSource;
    (globalThis as unknown as { setInterval: unknown }).setInterval = savedSetInterval;
  }
});

test("snapshot reconciliation keeps SSE updates and still removes missing residents", async () => {
  const row = (id: string, agent_status: AgentRow["agent_status"]): AgentRow => ({
    pane_id: id, name: id, agent: null, agent_status,
    status_since: "2026-12-20T00:00:00Z", last_change_seq: 1,
  });
  let resolveSecond!: (response: unknown) => void;
  const second = new Promise((resolve) => { resolveSecond = resolve; });
  let calls = 0;
  const savedFetch = globalThis.fetch;
  const savedEventSource = globalThis.EventSource;
  const savedSetInterval = globalThis.setInterval;
  let source: { onopen?: () => void; onmessage?: (event: { data: string }) => void } | null = null;
  class FakeEventSource {
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    constructor() { source = this; }
  }
  (globalThis as unknown as { fetch: unknown }).fetch = () => {
    calls += 1;
    if (calls === 1) return Promise.resolve({ ok: true, json: async () => [row("a", "working"), row("b", "idle")] });
    return second;
  };
  (globalThis as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
  (globalThis as unknown as { setInterval: unknown }).setInterval = () => 0;
  try {
    const state = new ResortState();
    const status = { dataset: {} as Record<string, string>, textContent: "" };
    startBridge(state, "", status as unknown as HTMLElement);
    for (let i = 0; i < 3; i += 1) await Promise.resolve();
    source!.onopen!();
    source!.onmessage!({ data: JSON.stringify({ pane_id: "a", name: "a", status: "done", at: "2026-12-20T00:01:00Z" }) });
    resolveSecond({ ok: true, json: async () => [row("a", "working")] });
    for (let i = 0; i < 3; i += 1) await Promise.resolve();
    const roster = new Map(state.getRoster().map((entry) => [entry.pane_id, entry.agent_status]));
    assert.equal(roster.get("a"), "done", "intervening SSE update survived snapshot");
    assert.equal(roster.has("b"), false, "resident missing from snapshot was removed");
    assert.equal(status.textContent, "bridge: connected");
  } finally {
    (globalThis as unknown as { fetch: unknown }).fetch = savedFetch;
    (globalThis as unknown as { EventSource: unknown }).EventSource = savedEventSource;
    (globalThis as unknown as { setInterval: unknown }).setInterval = savedSetInterval;
  }
});

test("an in-flight snapshot cannot overwrite a newer SSE event", async () => {
  const row: AgentRow = {
    pane_id: "pane-1",
    name: "One",
    agent: null,
    agent_status: "working",
    status_since: "2026-12-20T00:00:00Z",
    last_change_seq: 1,
  };
  let resolveSnapshot!: (response: unknown) => void;
  const pending = new Promise((resolve) => {
    resolveSnapshot = resolve;
  });
  const savedFetch = globalThis.fetch;
  const savedEventSource = globalThis.EventSource;
  const savedSetInterval = globalThis.setInterval;
  let source: { onopen?: () => void; onerror?: () => void; onmessage?: (event: { data: string }) => void } | null = null;
  class FakeEventSource {
    onopen?: () => void;
    onerror?: () => void;
    onmessage?: (event: { data: string }) => void;
    constructor() {
      source = this;
    }
  }
  (globalThis as unknown as { fetch: unknown }).fetch = () => pending;
  (globalThis as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
  (globalThis as unknown as { setInterval: unknown }).setInterval = () => 0;
  try {
    const state = new ResortState();
    const status = { dataset: {} as Record<string, string>, textContent: "" };
    startBridge(state, "", status as unknown as HTMLElement);
    source!.onmessage!({
      data: JSON.stringify({
        source: "test",
        pane_id: "pane-1",
        name: "One",
        agent: null,
        status: "done",
        at: "2026-12-20T00:01:00Z",
      }),
    });
    assert.equal(state.getRoster()[0].agent_status, "done");
    resolveSnapshot({ ok: true, json: async () => [row] });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(state.getRoster()[0].agent_status, "done", "stale snapshot did not overwrite SSE");
    assert.equal(status.textContent, "bridge: connected");
  } finally {
    (globalThis as unknown as { fetch: unknown }).fetch = savedFetch;
    (globalThis as unknown as { EventSource: unknown }).EventSource = savedEventSource;
    (globalThis as unknown as { setInterval: unknown }).setInterval = savedSetInterval;
  }
});
