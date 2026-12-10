import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error executable JS utility is intentionally imported directly.
import { normalizeMigrations } from "../scripts/normalize-ci-migrations.mjs";

test("normalizes duplicate migration versions deterministically with auditable checksums", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "migration-normalization-"));
  const source = path.join(root, "source"), destination = path.join(root, "normalized"), mappingFile = path.join(root, "mapping.json");
  await mkdir(source);
  await writeFile(path.join(source, "20261208000300_booking_amendment_lifecycle_permissions.sql"), "select 1;\n");
  await writeFile(path.join(source, "20261208000300_mobile_push_receipt_reconciliation.sql"), "select 2;\n");
  await writeFile(path.join(source, "20261208000500_after.sql"), "select 3;\n");
  const mapping = await normalizeMigrations(source, destination, mappingFile);
  assert.equal(mapping.length, 3);
  assert.deepEqual(mapping.map((row: { normalized: string }) => row.normalized), [
    "20261208000300_booking_amendment_lifecycle_permissions.sql",
    "20261208000301_mobile_push_receipt_reconciliation.sql",
    "20261208000500_after.sql",
  ]);
  const audit = JSON.parse(await readFile(mappingFile, "utf8"));
  assert.equal(audit.migrations.length, 3);
  assert.equal((await readdir(destination)).length, 3);
  await rm(root, { recursive: true, force: true });
});
