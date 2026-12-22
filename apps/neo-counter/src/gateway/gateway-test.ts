import assert from "node:assert/strict";
import { formatGatewayDisplay, gatewayRails } from "./money.js";

assert.equal(formatGatewayDisplay(50_000, "WORLD_CURRENCY"), "∞500");
assert.equal(formatGatewayDisplay(50_050, "world_currency"), "∞500.5");
assert.equal(formatGatewayDisplay(50_000, "USD"), "$500.00");
assert.equal(formatGatewayDisplay(Number.MAX_SAFE_INTEGER + 1, "WORLD_CURRENCY"), "—");
assert.deepEqual(gatewayRails("WORLD_CURRENCY"), ["BTC", "XCP", "NOMNI"]);
assert.deepEqual(gatewayRails("USD"), ["BTC", "XCP", "NOMNI", "USD"]);

console.log("NEO Counter gateway money tests passed");

import { checkoutResultUrl } from "./intent.js";
const base = "https://example.invalid/return";
for (const [status, reference, expected] of [
  ["success", undefined, "PENDING"],
  ["success", "synthetic-reference", "DETECTED"],
  ["cancel", undefined, "CANCELLED"],
  ["cancel", "synthetic-reference", "CANCELLED"],
] as const) {
  const params = new URL(checkoutResultUrl(base, status, "test-order", reference)).searchParams;
  assert.equal(params.get("settlement_state"), expected);
  assert.equal(params.get("settlement_confirmed"), "0");
}
console.log("NEO Counter redirect settlement regression tests passed");
