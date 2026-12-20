import { logLine } from "./log.ts";
import type { AgentRow, BridgeEvent, ResortState } from "./resort.ts";

const SNAPSHOT_INTERVAL_MS = 5000;
const SNAPSHOT_TIMEOUT_MS = 3000;

export function startBridge(
  state: ResortState,
  bridgeUrl: string,
  statusElement: HTMLElement,
): void {
  const base = bridgeUrl.replace(/\/+$/, "");
  const setStatus = (value: "connecting" | "online" | "offline", text: string): void => {
    statusElement.dataset.state = value;
    statusElement.textContent = text;
  };
  let snapshotSeq = 0;
  let eventVersion = 0;
  const paneVersions = new Map<string, number>();
  async function refreshSnapshot(): Promise<void> {
    const seq = ++snapshotSeq;
    const version = eventVersion;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const response = await Promise.race([
        fetch(`${base}/snapshot`),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("snapshot timeout")), SNAPSHOT_TIMEOUT_MS);
        }),
      ]);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const rows = (await response.json()) as AgentRow[];
      if (seq !== snapshotSeq) return;
      setStatus("online", "bridge: connected");
      const current = new Map(state.getRoster().map((row) => [row.pane_id, row]));
      const merged: AgentRow[] = [];
      const seen = new Set<string>();
      for (const row of rows ?? []) {
        if (!row || typeof row.pane_id !== "string" || !row.pane_id) continue;
        seen.add(row.pane_id);
        const touched = (paneVersions.get(row.pane_id) ?? 0) > version;
        const latest = current.get(row.pane_id);
        if (!touched) merged.push(row);
        else if (latest) merged.push(latest);
      }
      for (const [paneId, row] of current) {
        if ((paneVersions.get(paneId) ?? 0) > version) {
          if (!seen.has(paneId)) merged.push(row);
        }
      }
      state.applySnapshot(merged);
    } catch {
      if (seq === snapshotSeq) setStatus("offline", "bridge: disconnected");
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  void refreshSnapshot();
  setInterval(() => void refreshSnapshot(), SNAPSHOT_INTERVAL_MS);
  const events = new EventSource(`${base}/events`);
  events.onopen = () => {
    setStatus("online", "bridge: connected");
    void refreshSnapshot();
  };
  events.onerror = () => {
    setStatus("offline", "bridge: disconnected");
  };
  events.onmessage = (message) => {
    try {
      const event = JSON.parse(message.data) as BridgeEvent;
      state.applyEvent(event);
      if (event?.pane_id) paneVersions.set(event.pane_id, ++eventVersion);
    } catch (error) {
      logLine(`bad bridge event: ${String(error)}`);
    }
  };
}
