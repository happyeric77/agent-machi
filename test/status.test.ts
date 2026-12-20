import assert from "node:assert/strict";
import test from "node:test";
import { STATUS_COLORS, statusColor } from "../src/status.ts";

test("statusColor covers every state and falls back to unknown", () => {
  assert.equal(statusColor("working"), STATUS_COLORS.working);
  assert.equal(statusColor("idle"), STATUS_COLORS.idle);
  assert.equal(statusColor("blocked"), STATUS_COLORS.blocked);
  assert.equal(statusColor("done"), STATUS_COLORS.done);
  assert.equal(statusColor("unknown"), STATUS_COLORS.unknown);
  assert.equal(statusColor("elsewhere"), STATUS_COLORS.unknown);
});
