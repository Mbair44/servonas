import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { normalizeMigrations, reviewedDispositions, reviewedOverlaps } from "../scripts/normalize-ci-migrations.mjs";

const repository = process.cwd();

async function withTemp(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ci-migration-normalization-"));
  try { await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}

test("normalization preserves distinct bodies and applies reviewed exact supersessions once", async () => {
  await withTemp(async root => {
    const destination = path.join(root, "normalized"), mapPath = path.join(root, "mapping.json");
    await mkdir(destination);
    const rows = await normalizeMigrations(path.join(repository, "supabase/migrations"), destination, mapPath);
    const files = (await readdir(path.join(repository, "supabase/migrations"))).filter(name => name.endsWith(".sql"));
    const output = (await readdir(destination)).filter(name => name.endsWith(".sql"));
    const skippedPairs = reviewedOverlaps.filter(pair => !pair.preserveBoth && files.includes(pair.canonical) && files.includes(pair.superseded));
    assert.equal(rows.length, files.length);
    assert.equal(output.length, files.length - skippedPairs.length);
    assert.equal(new Set(output.map(file => file.slice(0, 14))).size, output.length);
    for (const row of rows.filter(item => item.apply)) {
      assert.deepEqual(await readFile(path.join(destination, row.normalized)), await readFile(path.join(repository, "supabase/migrations", row.original)));
      assert.equal(row.sha256.length, 64);
    }
    const audit = JSON.parse(await readFile(mapPath, "utf8"));
    assert.equal(audit.reviewedVersionGroups.length, 8);
    assert.equal(audit.migrations.filter(row => row.original === "20261210000800_jira126_timeline_event_types.sql").length, 1);
    assert.deepEqual(rows.filter(row => !row.apply).map(row => row.original).sort(), [
      "20260822000300_repair_booking_funnel_event_constraint.sql",
      "20260915000400_repair_sales_customer_metrics.sql",
      "20261211000100_ticket39_setup_amendment_evidence.sql",
      "20261211000200_ticket39_amendment_evidence_write_paths.sql",
    ]);
    for (const pair of skippedPairs.filter(row => row.normalizedAnchor === row.superseded)) {
      const anchor = rows.find(row => row.original === pair.superseded);
      const later = rows.find(row => row.original === pair.canonical);
      assert.equal(anchor.apply, true);
      assert.equal(later.apply, false);
      assert.ok(anchor.normalized < rows.find(row => row.original === "20261210000800_ticket39_atomic_setup_amendment_commit.sql").normalized);
    }
    for (const row of audit.reviewedOverlaps) assert.equal(row.canonicalSha256, row.supersededSha256);
  });
});

test("unreviewed Jira #39 schema overlaps fail closed", async () => {
  await withTemp(async root => {
    const source = path.join(root, "source"), destination = path.join(root, "out");
    await mkdir(source); await mkdir(destination);
    await writeFile(path.join(source, "20991231000001_ticket39_first.sql"), "create table public.unreviewed_shared_object (id uuid);\n");
    await writeFile(path.join(source, "20991231000002_ticket39_second.sql"), "create table public.unreviewed_shared_object (id text);\n");
    await assert.rejects(normalizeMigrations(source, destination, path.join(root, "map.json")), /Unreviewed schema overlap/);
  });
});

test("reviewed dispositions enumerate all eight collision groups in explicit order", () => {
  assert.equal(reviewedDispositions.length, 8);
  for (const group of reviewedDispositions) {
    assert.equal(new Set(group.members).size, group.members.length);
    assert.deepEqual(group.order, group.members);
    assert.ok(group.reason.length > 10);
  }
});

test("unknown duplicate timestamps fail closed", async () => {
  await withTemp(async root => {
    const source = path.join(root, "source"), destination = path.join(root, "out");
    await mkdir(source); await mkdir(destination);
    await writeFile(path.join(source, "20991231000001_a.sql"), "select 1;\n");
    await writeFile(path.join(source, "20991231000001_b.sql"), "select 2;\n");
    await assert.rejects(normalizeMigrations(source, destination, path.join(root, "map.json")), /Unknown or incomplete duplicate migration group/);
  });
});

test("unreviewed exact duplicate bodies fail closed", async () => {
  await withTemp(async root => {
    const source = path.join(root, "source"), destination = path.join(root, "out");
    await mkdir(source); await mkdir(destination);
    await writeFile(path.join(source, "20991231000001_a.sql"), "select 42;\n");
    await writeFile(path.join(source, "20991231000002_b.sql"), "select 42;\n");
    await assert.rejects(normalizeMigrations(source, destination, path.join(root, "map.json")), /Unreviewed exact duplicate migration bodies/);
  });
});
