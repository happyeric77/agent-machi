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
  let eventEpoch = 0;
  async function refreshSnapshot(): Promise<void> {
    const seq = ++snapshotSeq;
    const epoch = eventEpoch;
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
      if (epoch === eventEpoch) state.applySnapshot(rows);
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
      state.applyEvent(JSON.parse(message.data) as BridgeEvent);
      eventEpoch += 1;
    } catch (error) {
      logLine(`bad bridge event: ${String(error)}`);
    }
  };
}
