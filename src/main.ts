import { startBridge } from "./bridge.ts";
import { getLog } from "./log.ts";
import { LogPanel, RosterPanel } from "./panels.ts";
import { ResortRenderer } from "./renderer.ts";
import { ResortState } from "./resort.ts";
import "./style.css";

declare global {
  interface Window {
    __agentMachi?: {
      log: () => readonly string[];
      screenPoints: () => { paneId: string; x: number; y: number }[];
    };
  }
}

const app = document.querySelector<HTMLDivElement>("#app");
if (!app) throw new Error("Missing #app");
const statusElement = document.querySelector<HTMLDivElement>("#bridge-status");
if (!statusElement) throw new Error("Missing #bridge-status");
const resetButton = document.querySelector<HTMLButtonElement>("#reset-view");
if (!resetButton) throw new Error("Missing #reset-view");
const viewHint = document.querySelector<HTMLSpanElement>("#view-hint");

const params = new URLSearchParams(window.location.search);
// The bridge serves this page in production, so same-origin is the default;
// Vite dev runs on its own port with the bridge still on 8731.
const bridgeUrl =
  params.get("bridge") ||
  (import.meta.env.DEV ? `http://${location.hostname}:8731` : location.origin);

const interactive = !/^(0|off|disabled)$/i.test(params.get("interaction") ?? "");
const state = new ResortState();
new RosterPanel(state);
new LogPanel(state, bridgeUrl);
const renderer = new ResortRenderer(app, state, viewHint, interactive);
resetButton.addEventListener("click", () => renderer.resetView());
startBridge(state, bridgeUrl, statusElement);

// Test hook for the acceptance harness: not part of the shipped page.
if (import.meta.env.DEV) {
  window.__agentMachi = { log: getLog, screenPoints: () => renderer.getResidentScreenPoints() };
}
