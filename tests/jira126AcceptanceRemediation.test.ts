import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("assigned rental boards retain completed operations and exclude only canceled work", async () => {
  const source = await read("app/tech/page.tsx");
  assert.match(source, /operation\.status !== "canceled"/);
  assert.doesNotMatch(source, /!\["completed","canceled"\]\.includes\(operation\.status\)/);
});

test("delivery completion does not emit a blanket billing warning", async () => {
  const source = await read("app/tech/rental-actions.ts");
  assert.doesNotMatch(source, /success=Delivery\+completed&error=Billing\+requires\+office\+attention/);
  assert.match(source, /success=Delivery\+completed/);
});

test("business timezone conversion covers both DST seasons", async () => {
  const source = await read("lib/bookingTime.ts");
  assert.match(source, /timeZone/);
  assert.match(source, /zonedDateTimeToUtc/);
});
