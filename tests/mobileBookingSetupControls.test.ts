import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("BookingDetails exposes optional server-derived setup controls", async () => {
  const source = await readFile(
    new URL("../apps/mobile/components/booking-details.tsx", import.meta.url),
    "utf8",
  );
  for (const marker of [
    "item.setup.eligible",
    "draft.setupProductIds.includes(item.id)",
    "toggleSetup(item.id)",
    "item.setup.complimentary",
    "item.setup.minimumChargeCents",
    "setupProductIds: draft.setupProductIds",
    'accessibilityRole="checkbox"',
  ]) assert.ok(source.includes(marker), marker);
});

test("setup selections are cleared when rental equipment is removed", async () => {
  const source = await readFile(
    new URL("../apps/mobile/components/booking-details.tsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /setupProductIds = next/);
  assert.match(source, /filter\(\(productId\) => productId !== id\)/);
});
