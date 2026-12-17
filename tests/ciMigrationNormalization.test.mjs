import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { normalizeMigrations, reviewedDispositions, reviewedOverlaps, reviewedForwardCorrections } from "../scripts/normalize-ci-migrations.mjs";

const repository = process.cwd();

async function withTemp(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), "ci-migration-normalization-"));
  try { await run(root); } finally { await rm(root, { recursive: true, force: true }); }
}

test("normalization retains every unique body and excludes only reviewed exact supersessions", async () => {
  await withTemp(async root => {
    const destination = path.join(root, "normalized");
    await mkdir(destination);
    const mapPath = path.join(root, "mapping.json");
    const rows = await normalizeMigrations(path.join(repository, "supabase/migrations"), destination, mapPath);
    const files = await readdir(path.join(repository, "supabase/migrations"));
    const output = await readdir(destination);
    const superseded = reviewedOverlaps.map(entry => entry.superseded);
    assert.equal(rows.length, files.filter(file => file.endsWith(".sql")).length);
    assert.equal(output.length, rows.filter(row => row.apply).length);
    assert.equal(rows.filter(row => !row.apply).length, superseded.filter(file => files.includes(file)).length);
    for (const file of superseded.filter(name => files.includes(name))) {
      const disposition = reviewedOverlaps.find(pair => pair.superseded === file);
      assert.equal(rows.find(row => row.original === file)?.apply, disposition.normalizedAnchor === file);
    }
    for (const row of rows.filter(entry => entry.apply)) {
      const body = await readFile(path.join(destination, row.normalized));
      const source = await readFile(path.join(repository, "supabase/migrations", row.original));
      assert.deepEqual(body, source, `unique body changed for ${row.original}`);
      assert.equal(row.sha256.length, 64);
    }
    const mapping = JSON.parse(await readFile(mapPath, "utf8"));
    assert.equal(mapping.reviewedVersionGroups.length, 9);
    assert.equal(mapping.reviewedOverlaps.length, reviewedOverlaps.length);
    assert.equal(mapping.reviewedForwardCorrections.length, reviewedForwardCorrections.length);
    for (const pair of mapping.reviewedOverlaps) assert.equal(pair.canonicalSha256, pair.supersededSha256);
    for (const pair of reviewedOverlaps.filter(entry => entry.normalizedAnchor === entry.superseded)) {
      const anchor = rows.find(row => row.original === pair.superseded);
      const laterCanonicalSlot = rows.find(row => row.original === pair.canonical);
      assert.equal(anchor?.apply, true);
      assert.equal(anchor?.appliedFrom, pair.canonical);
      assert.equal(laterCanonicalSlot?.apply, false);
      assert.ok(anchor.normalized < rows.find(row => row.original === "20261210000800_ticket39_atomic_setup_amendment_commit.sql").normalized);
    }
    const packageFiles = [
      "20261211000100_ticket39_setup_amendment_evidence.sql",
      "20261211000200_ticket39_amendment_evidence_write_paths.sql",
      "20261210000800_ticket39_atomic_setup_amendment_commit.sql",
      "20261210000900_ticket39_amendment_inventory_revalidation.sql",
      "20261210001000_ticket39_shared_financial_lock.sql",
      "20261210001100_ticket39_refund_claim_and_payment_lock.sql",
      "20261210001200_ticket39_server_derived_amendment_commit.sql",
      "20261210001300_ticket39_production_compatibility_remediation.sql",
    ];
    let packagePrevious = "";
    for (const canonical of packageFiles) {
      const applied = rows.filter(row => row.apply && (row.appliedFrom === canonical || row.original === canonical));
      assert.equal(applied.length, 1, `approved package body must apply exactly once: ${canonical}`);
      assert.ok(applied[0].normalized > packagePrevious, `approved package dependency order changed at ${canonical}`);
      packagePrevious = applied[0].normalized;
    }
  });
});

test("unknown duplicate timestamp groups fail closed", async () => {
  await withTemp(async root => {
    const source = path.join(root, "source"), destination = path.join(root, "out");
    await mkdir(source); await mkdir(destination);
    await writeFile(path.join(source, "20991231000001_first.sql"), "select 1;\n");
    await writeFile(path.join(source, "20991231000001_second.sql"), "select 2;\n");
    await assert.rejects(normalizeMigrations(source, destination, path.join(root, "map.json")), /Unknown or incomplete duplicate migration group/);
  });
});

test("unknown exact body overlaps fail closed", async () => {
  await withTemp(async root => {
    const source = path.join(root, "source"), destination = path.join(root, "out");
    await mkdir(source); await mkdir(destination);
    await writeFile(path.join(source, "20991231000001_first.sql"), "select 42;\n");
    await writeFile(path.join(source, "20991231000002_second.sql"), "select 42;\n");
    await assert.rejects(normalizeMigrations(source, destination, path.join(root, "map.json")), /Unreviewed exact duplicate migration bodies/);
  });
});

test("reviewed disposition covers all nine known timestamp collision groups", () => {
  assert.equal(reviewedDispositions.length, 9);
  for (const entry of reviewedDispositions) {
    assert.equal(new Set(entry.members).size, entry.members.length);
    assert.deepEqual(entry.order, entry.members);
    assert.ok(entry.reason.length > 20);
  }
});

test("bootstrap excludes the exact eight bundle bodies and preserves approved bundle order", async () => {
  const packageRoot = path.join(repository, "docs/jira39-release2-production-package");
  const order = [
    "20261211000100_ticket39_setup_amendment_evidence.sql",
    "20261211000200_ticket39_amendment_evidence_write_paths.sql",
    "20261210000800_ticket39_atomic_setup_amendment_commit.sql",
    "20261210000900_ticket39_amendment_inventory_revalidation.sql",
    "20261210001000_ticket39_shared_financial_lock.sql",
    "20261210001100_ticket39_refund_claim_and_payment_lock.sql",
    "20261210001200_ticket39_server_derived_amendment_commit.sql",
    "20261210001300_ticket39_production_compatibility_remediation.sql",
  ];
  const bootstrap = await readFile(path.join(repository, "scripts/bootstrap-ticket39-supabase.sh"), "utf8");
  const exclusion = bootstrap.match(/production_migrations=\(([\s\S]*?)\n\)/)?.[1];
  assert.ok(exclusion, "explicit automatic-chain exclusions missing");
  assert.deepEqual(exclusion.trim().split(/\s+/), order);
  for (const superseded of [
    "20261210000600_ticket39_setup_amendment_evidence.sql",
    "20261210000700_ticket39_amendment_evidence_write_paths.sql",
  ]) assert.ok(bootstrap.includes(superseded), `superseded automatic migration not excluded: ${superseded}`);

  const combined = await readFile(path.join(packageRoot, "combined.sql"), "utf8");
  let previous = -1;
  for (const name of order) {
    const body = await readFile(path.join(packageRoot, "migrations", name), "utf8");
    const source = await readFile(path.join(repository, "supabase/migrations", name), "utf8");
    assert.deepEqual(body, source, `package body differs from migration source: ${name}`);
    const marker = `-- SOURCE: supabase/migrations/${name}\n`;
    const markerPosition = combined.indexOf(marker);
    assert.notEqual(markerPosition, -1, `combined.sql omits ${name}`);
    assert.equal(combined.indexOf(marker, markerPosition + marker.length), -1, `combined.sql repeats ${name}`);
    const position = markerPosition + marker.length;
    const nextMarker = combined.indexOf("-- SOURCE: supabase/migrations/", position);
    const end = nextMarker === -1 ? combined.lastIndexOf("\ncommit;") : nextMarker;
    const bundledBody = combined.slice(position, end).trim();
    const sourceBody = body.replace(/\bbegin;\s*/i, "").replace(/\s*commit;\s*$/i, "").trim();
    const schemaLines = value => value.split("\n").filter(line => line.trim() && !/^\s*notify\s+pgrst\s*,/i.test(line)).join("\n");
    assert.equal(schemaLines(bundledBody), schemaLines(sourceBody), `combined.sql body differs for ${name}`);
    assert.ok(position > previous, `combined.sql dependency order changed at ${name}`);
    previous = markerPosition;
  }
});

test("disposable Jira #8 lifecycle runs before Jira #116 refund review", async () => {
  const bootstrap = await readFile(path.join(repository, "scripts/bootstrap-ticket39-supabase.sh"), "utf8");
  const postBundle = bootstrap.match(/post_bundle_migrations=\(([\s\S]*?)\n\)/)?.[1];
  assert.ok(postBundle);
  const sequence = [
    "20261216000100_jira8_forward_tax_lifecycle.sql",
    "20261216130000_jira116_refund_review.sql",
    "20261216162513_jira116_refund_evidence_guard.sql",
    "20261216163228_jira8_tenant_tax_activation.sql",
    "20261216164615_jira116_void_evidence_guard.sql",
  ];
  const rehearsal = await readFile(path.join(repository, "scripts/test-jira39-production-bundle.sh"), "utf8");
  for (const source of [postBundle, rehearsal]) {
    let previous = -1;
    for (const migration of sequence) {
      const position = source.indexOf(migration);
      assert.ok(position > previous, `${migration} must follow its dependency`);
      previous = position;
    }
  }
  assert.match(await readFile(path.join(repository, "supabase/migrations", sequence[1]), "utf8"), /references public\.stripe_tax_lifecycle_jobs\(id\)/);
});

test("unpaid payment guard follows the original commit in the disposable bundle", async () => {
  const original = "20261215000600_jira39_unpaid_setup_commit.sql";
  const guard = "20261217003418_jira39_unpaid_pending_payment_guard.sql";
  for (const filename of ["scripts/bootstrap-ticket39-supabase.sh", "scripts/test-jira39-production-bundle.sh"]) {
    const source = await readFile(path.join(repository, filename), "utf8");
    assert.ok(source.indexOf(original) >= 0 && source.indexOf(guard) > source.indexOf(original));
  }
});

test("disposable booking fixture excludes only the paired owner-provisioned admin rollout", async () => {
  const bootstrap = await readFile(path.join(repository, "scripts/bootstrap-ticket39-supabase.sh"), "utf8");
  const excluded = bootstrap.match(/production_only_admin_migrations=\(([\s\S]*?)\n\)/)?.[1];
  assert.deepEqual(excluded?.trim().split(/\s+/), [
    "20261216183334_require_explicit_platform_admin_entitlement.sql",
    "20261216213009_harden_legacy_platform_admin_policies.sql",
  ]);
  assert.match(await readFile(path.join(repository, "supabase/migrations", "20261216183334_require_explicit_platform_admin_entitlement.sql"), "utf8"), /Provision at least one approved, active platform administrator/);
});

test("concurrency rehearsal restores synthetic table capacity before unpaid booking checks", async () => {
  const script = await readFile(path.join(repository, "scripts/test-jira39-additive-behavior.sh"), "utf8");
  const restricted = script.indexOf("set stock_quantity=4");
  const asserted = script.indexOf('[[ "$winner_count" == 1 ]]');
  const restored = script.indexOf("set stock_quantity=100");
  assert.ok(restricted >= 0 && asserted > restricted && restored > asserted);
});

test("inventory buffer correction reapplies after the exact production bundle", async () => {
  const migration = "20261216224942_jira39_inventory_buffer_binding.sql";
  const bootstrap = await readFile(path.join(repository, "scripts/bootstrap-ticket39-supabase.sh"), "utf8");
  assert.match(bootstrap, new RegExp(migration));
  const rehearsal = await readFile(path.join(repository, "scripts/test-jira39-production-bundle.sh"), "utf8");
  assert.ok(rehearsal.indexOf("combined.sql") < rehearsal.indexOf(migration));
  const original = await readFile(path.join(repository, "supabase/migrations/20261210000900_ticket39_amendment_inventory_revalidation.sql"), "utf8");
  const correction = await readFile(path.join(repository, "supabase/migrations", migration), "utf8");
  assert.match(correction, /settings\.buffer_minutes/);
  assert.match(original, /select coalesce\(buffer_minutes,60\) into buffer_minutes/);
});
