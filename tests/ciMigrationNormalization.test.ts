import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error executable JS utility is intentionally imported directly.
import { normalizeMigrations } from "../scripts/normalize-ci-migrations.mjs";

const repository = process.cwd();

test("normalizes duplicate migration versions deterministically with auditable checksums", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "migration-normalization-"));
  const source = path.join(root, "source"), destination = path.join(root, "normalized"), mappingFile = path.join(root, "mapping.json");
  await mkdir(source);
  await writeFile(path.join(source, "20261208000300_booking_amendment_lifecycle_permissions.sql"), "select 1;\n");
  await writeFile(path.join(source, "20261208000300_mobile_push_receipt_reconciliation.sql"), "select 2;\n");
  await writeFile(path.join(source, "20261210000600_jira126_assignment_reconciliation_consolidation.sql"), "select 4;\n");
  const evidence = await readFile(path.join(repository, "supabase/migrations/20261211000100_ticket39_setup_amendment_evidence.sql"));
  const evidenceWrites = await readFile(path.join(repository, "supabase/migrations/20261211000200_ticket39_amendment_evidence_write_paths.sql"));
  await writeFile(path.join(source, "20261210000600_ticket39_setup_amendment_evidence.sql"), evidence);
  await writeFile(path.join(source, "20261211000100_ticket39_setup_amendment_evidence.sql"), evidence);
  await writeFile(path.join(source, "20261210000700_jira126_activity_attribution_correction.sql"), "select 6;\n");
  await writeFile(path.join(source, "20261210000700_ticket39_amendment_evidence_write_paths.sql"), evidenceWrites);
  await writeFile(path.join(source, "20261211000200_ticket39_amendment_evidence_write_paths.sql"), evidenceWrites);
  await writeFile(path.join(source, "20261210000800_jira126_timeline_event_types.sql"), "select 8;\n");
  await writeFile(path.join(source, "20261210000800_ticket39_atomic_setup_amendment_commit.sql"), "select 9;\n");
  await writeFile(path.join(source, "20261208000500_after.sql"), "select 3;\n");
  const mapping = await normalizeMigrations(source, destination, mappingFile);
  assert.equal(mapping.length, 11);
  const applied = mapping.filter((row: { apply: boolean }) => row.apply);
  assert.deepEqual(applied.map((row: { normalized: string }) => row.normalized), [
    "20261208000300_booking_amendment_lifecycle_permissions.sql",
    "20261208000301_mobile_push_receipt_reconciliation.sql",
    "20261208000500_after.sql",
    "20261210000600_jira126_assignment_reconciliation_consolidation.sql",
    "20261210000601_ticket39_setup_amendment_evidence.sql",
    "20261210000700_jira126_activity_attribution_correction.sql",
    "20261210000701_ticket39_amendment_evidence_write_paths.sql",
    "20261210000800_jira126_timeline_event_types.sql",
    "20261210000801_ticket39_atomic_setup_amendment_commit.sql",
  ]);
  const audit = JSON.parse(await readFile(mappingFile, "utf8"));
  assert.equal(audit.migrations.length, 11);
  assert.equal((await readdir(destination)).length, 9);
  for (const row of applied) {
    const normalized = await readFile(path.join(destination, row.normalized));
    assert.equal(row.sha256, (await import("node:crypto")).createHash("sha256").update(normalized).digest("hex"));
  }
  await rm(root, { recursive: true, force: true });
});

test("rejects duplicate migration versions without a reviewed dependency order", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "migration-normalization-unknown-"));
  const source = path.join(root, "source"), destination = path.join(root, "normalized"), mappingFile = path.join(root, "mapping.json");
  await mkdir(source);
  await writeFile(path.join(source, "20261212000100_unknown_a.sql"), "select 1;\n");
  await writeFile(path.join(source, "20261212000100_unknown_b.sql"), "select 2;\n");
  await assert.rejects(normalizeMigrations(source, destination, mappingFile), /Unknown or incomplete duplicate migration group 20261212000100/);
  await rm(root, { recursive: true, force: true });
});
