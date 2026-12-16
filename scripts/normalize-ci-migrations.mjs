import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

// Reviewed version groups retain every distinct body. A superseded entry is
// omitted only when its exact bytes match the declared canonical package body.
export const reviewedDispositions = [
  { version: "20261208000300", canonical: "20261208000300_booking_amendment_lifecycle_permissions.sql", members: ["20261208000300_booking_amendment_lifecycle_permissions.sql", "20261208000300_mobile_push_receipt_reconciliation.sql"], superseded: [], order: ["20261208000300_booking_amendment_lifecycle_permissions.sql", "20261208000300_mobile_push_receipt_reconciliation.sql"], reason: "Distinct bodies; both are preserved and applied in reviewed order." },
  { version: "20261208000400", canonical: "20261208000400_fix_mixed_checkout_setup_null_reconciliation.sql", members: ["20261208000400_fix_mixed_checkout_setup_null_reconciliation.sql", "20261208000400_mobile_push_rpc_privilege_hardening.sql"], superseded: [], order: ["20261208000400_fix_mixed_checkout_setup_null_reconciliation.sql", "20261208000400_mobile_push_rpc_privilege_hardening.sql"], reason: "Distinct bodies; both are preserved and applied in reviewed order." },
  { version: "20261209000100", canonical: "20261209000100_booking_amendment_persistent_lifecycle.sql", members: ["20261209000100_booking_amendment_persistent_lifecycle.sql", "20261209000100_timekeeping_employee_settings_read.sql"], superseded: [], order: ["20261209000100_booking_amendment_persistent_lifecycle.sql", "20261209000100_timekeeping_employee_settings_read.sql"], reason: "Distinct bodies; both are preserved and applied in reviewed order." },
  { version: "20261209000500", canonical: "20261209000500_jira126_rental_operations.sql", members: ["20261209000500_jira126_rental_operations.sql", "20261209000500_mobile_push_receipt_acl_and_diagnostics.sql"], superseded: [], order: ["20261209000500_jira126_rental_operations.sql", "20261209000500_mobile_push_receipt_acl_and_diagnostics.sql"], reason: "Distinct bodies; both are preserved and applied in reviewed order." },
  { version: "20261210000100", canonical: "20261210000100_jira126_operation_reconciliation.sql", members: ["20261210000100_jira126_operation_reconciliation.sql", "20261210000100_fix_mixed_invoice_setup_quote_handoff.sql"], superseded: [], order: ["20261210000100_jira126_operation_reconciliation.sql", "20261210000100_fix_mixed_invoice_setup_quote_handoff.sql"], reason: "Distinct bodies; both are preserved and applied in reviewed order." },
  { version: "20261210000600", canonical: "20261210000600_jira126_assignment_reconciliation_consolidation.sql", members: ["20261210000600_jira126_assignment_reconciliation_consolidation.sql", "20261210000600_ticket39_setup_amendment_evidence.sql"], superseded: ["20261210000600_ticket39_setup_amendment_evidence.sql"], order: ["20261210000600_jira126_assignment_reconciliation_consolidation.sql", "20261210000600_ticket39_setup_amendment_evidence.sql"], reason: "This Jira #39 body is byte-identical to canonical production migration 20261211000100; apply the canonical body once in its approved dependency position." },
  { version: "20261210000700", canonical: "20261210000700_jira126_activity_attribution_correction.sql", members: ["20261210000700_jira126_activity_attribution_correction.sql", "20261210000700_ticket39_amendment_evidence_write_paths.sql"], superseded: ["20261210000700_ticket39_amendment_evidence_write_paths.sql"], order: ["20261210000700_jira126_activity_attribution_correction.sql", "20261210000700_ticket39_amendment_evidence_write_paths.sql"], reason: "This Jira #39 body is byte-identical to canonical production migration 20261211000200; apply the canonical body once after evidence tables exist." },
  { version: "20261210000800", canonical: "20261210000800_jira126_timeline_event_types.sql", members: ["20261210000800_jira126_timeline_event_types.sql", "20261210000800_ticket39_atomic_setup_amendment_commit.sql"], superseded: [], order: ["20261210000800_jira126_timeline_event_types.sql", "20261210000800_ticket39_atomic_setup_amendment_commit.sql"], reason: "Distinct schema operations; preserve and apply both in reviewed dependency order." },
  { version: "20261215000600", canonical: "20261215000600_jira104_144_legacy_bundle_accessories.sql", members: ["20261215000600_jira104_144_legacy_bundle_accessories.sql", "20261215000600_jira39_unpaid_setup_commit.sql"], superseded: [], order: ["20261215000600_jira104_144_legacy_bundle_accessories.sql", "20261215000600_jira39_unpaid_setup_commit.sql"], reason: "Mainline assigned the same timestamp to distinct accessory and unpaid-amendment migrations; preserve both bodies in dependency order for exact-bundle CI." },
];

export const reviewedOverlaps = [
  { canonical: "20260822000200_expand_booking_funnel_event_names.sql", superseded: "20260822000300_repair_booking_funnel_event_constraint.sql", normalizedAnchor: "20260822000200_expand_booking_funnel_event_names.sql", dependencyOrder: 1, reason: "Exact byte-identical constraint replacement; the earlier migration already contains the complete operation, and the later copy contributes no unique schema operation." },
  { canonical: "20260915000150_platform_admin_sales_performance.sql", superseded: "20260915000400_repair_sales_customer_metrics.sql", normalizedAnchor: "20260915000150_platform_admin_sales_performance.sql", dependencyOrder: 1, reason: "Exact byte-identical function/grant definitions; the earlier migration already contains every operation and the later copy contributes no unique schema operation." },
  { canonical: "20261211000100_ticket39_setup_amendment_evidence.sql", superseded: "20261210000600_ticket39_setup_amendment_evidence.sql", normalizedAnchor: "20261210000600_ticket39_setup_amendment_evidence.sql", dependencyOrder: 1, reason: "Exact byte-identical Jira #39 evidence table/policy migration. Emit the approved 11000100 canonical body at the 10000600 dependency slot after the distinct Jira #126 migration, so 10000800 sees its tables; skip the later duplicate slot." },
  { canonical: "20261211000200_ticket39_amendment_evidence_write_paths.sql", superseded: "20261210000700_ticket39_amendment_evidence_write_paths.sql", normalizedAnchor: "20261210000700_ticket39_amendment_evidence_write_paths.sql", dependencyOrder: 2, reason: "Exact byte-identical Jira #39 evidence function/grant migration. Emit the approved 11000200 canonical body at the 10000700 dependency slot after its tables and before 10000800; skip the later duplicate slot." },
];

export const reviewedForwardCorrections = [
  { migration: "20261210001300_ticket39_production_compatibility_remediation.sql", replaces: ["claim_completed_job_payment_operation", "claim_booking_amendment_refund_intent", "commit_booking_amendment_setup_derived", "commit_booking_amendment_setup"], introduces: ["apply_ticket39_committed_fulfillment_revision", "apply_ticket39_inventory_delta"], dependencyOrder: 8, reason: "Intentional forward-only CREATE OR REPLACE correction after the first implementations in 10001100 and 10001200, plus fulfillment/inventory triggers; retained and applied last." },
];

const duplicateOrder = new Map(reviewedDispositions.map(entry => [entry.version, entry.order]));
const dispositionByFile = new Map(reviewedDispositions.flatMap(entry => entry.members.map(file => [file, entry])));
const overlapBySuperseded = new Map(reviewedOverlaps.map(entry => [entry.superseded, entry]));
const overlapByCanonical = new Map(reviewedOverlaps.map(entry => [entry.canonical, entry]));

const digest = async file => createHash("sha256").update(await readFile(file)).digest("hex");
const version = file => file.slice(0, 14);

export async function normalizeMigrations(source, destination, mappingFile) {
  const files = (await readdir(source)).filter(file => file.endsWith(".sql")).sort();
  const groups = new Map();
  for (const file of files) (groups.get(version(file)) ?? groups.set(version(file), []).get(version(file))).push(file);
  const ordered = [];
  for (const [v, group] of groups) {
    const explicit = duplicateOrder.get(v);
    if (group.length > 1) {
      if (!explicit || explicit.length !== group.length || explicit.some(file => !group.includes(file))) throw new Error(`Unknown or incomplete duplicate migration group ${v}`);
      ordered.push(...explicit);
    } else ordered.push(...group);
  }
  for (const disposition of reviewedDispositions) {
    const present = files.filter(file => version(file) === disposition.version);
    if (present.length > 1 && (present.length !== disposition.members.length || disposition.members.some(file => !present.includes(file)))) {
      throw new Error(`Unrecognized members in reviewed migration group ${disposition.version}`);
    }
  }
  for (const { superseded, canonical } of reviewedOverlaps) {
    if (!files.includes(superseded)) continue;
    if (!files.includes(canonical)) throw new Error(`Missing reviewed canonical migration ${canonical}`);
    const [supersededBody, canonicalBody] = await Promise.all([
      readFile(path.join(source, superseded)), readFile(path.join(source, canonical)),
    ]);
    if (!supersededBody.equals(canonicalBody)) throw new Error(`Reviewed supersession no longer byte-identical: ${superseded} vs ${canonical}`);
  }
  const bodiesByHash = new Map();
  for (const file of files) {
    const hash = await digest(path.join(source, file));
    (bodiesByHash.get(hash) ?? bodiesByHash.set(hash, []).get(hash)).push(file);
  }
  for (const copies of bodiesByHash.values()) {
    if (copies.length < 2) continue;
    const declared = reviewedOverlaps.some(row => copies.includes(row.canonical) && copies.includes(row.superseded) && copies.length === 2);
    if (!declared) throw new Error(`Unreviewed exact duplicate migration bodies: ${copies.join(", ")}`);
  }
  const ticket39Files = files.filter(file => file.includes("ticket39"));
  const objectOwners = new Map();
  const register = (kind, name, file) => {
    const key = `${kind}:${name.toLowerCase()}`;
    (objectOwners.get(key) ?? objectOwners.set(key, []).get(key)).push(file);
  };
  const declarationPatterns = [
    ["table", /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z0-9_]+)/gi],
    ["policy", /\bcreate\s+policy\s+["']([^"']+)["']\s+on\s+public\.([a-z0-9_]+)/gi],
    ["trigger", /\bcreate\s+trigger\s+([a-z0-9_]+)[\s\S]*?\bon\s+public\.([a-z0-9_]+)/gi],
    ["constraint", /\badd\s+constraint\s+([a-z0-9_]+)/gi],
    ["index", /\bcreate\s+index\s+(?:if\s+not\s+exists\s+)?([a-z0-9_]+)/gi],
    ["function", /\bcreate\s+(?:or\s+replace\s+)?function\s+public\.([a-z0-9_]+)\s*\(/gi],
  ];
  for (const file of ticket39Files) {
    const body = await readFile(path.join(source, file), "utf8");
    for (const [kind, pattern] of declarationPatterns) {
      for (const match of body.matchAll(pattern)) {
        const name = kind === "policy" ? `${match[2]}.${match[1]}` : kind === "trigger" ? `${match[2]}.${match[1]}` : match[1];
        register(kind, name, file);
      }
    }
  }
  for (const [key, owners] of objectOwners) {
    const uniqueOwners = [...new Set(owners)];
    if (uniqueOwners.length < 2) continue;
    const exactPair = reviewedOverlaps.some(row => uniqueOwners.length === 2 && uniqueOwners.includes(row.canonical) && uniqueOwners.includes(row.superseded));
    if (exactPair) continue;
    const [kind, name] = key.split(":");
    const correction = reviewedForwardCorrections.find(row => row.migration === uniqueOwners.at(-1));
    if (kind !== "function" || !correction || !correction.replaces.includes(name) || uniqueOwners.at(-1) !== [...uniqueOwners].sort().at(-1)) {
      throw new Error(`Unreviewed overlapping Jira #39 schema operation ${key}: ${uniqueOwners.join(", ")}`);
    }
  }
  await mkdir(destination, { recursive: true });
  if ((await readdir(destination)).length) throw new Error(`Normalization destination must be empty: ${destination}`);
  const mapping = [];
  const seen = new Set();
  const occupiedVersions = new Set(files.map(version));
  let last = "";
  for (const original of ordered) {
    let normalizedVersion = version(original);
    if (groups.get(version(original)).length > 1) {
      const rank = duplicateOrder.get(version(original)).indexOf(original);
      normalizedVersion = String(Number(version(original)) + rank);
      while (occupiedVersions.has(normalizedVersion) && normalizedVersion !== version(original)) normalizedVersion = String(Number(normalizedVersion) + 1);
      occupiedVersions.add(normalizedVersion);
    }
    const normalized = `${normalizedVersion}_${original.slice(15)}`;
    if (seen.has(normalized) || normalized <= last) throw new Error(`Non-unique or out-of-order normalized migration ${normalized}`);
    seen.add(normalized); last = normalized;
    const sourceFile = path.join(source, original), destinationFile = path.join(destination, normalized);
    const groupDisposition = dispositionByFile.get(original);
    const supersededOverlap = overlapBySuperseded.get(original);
    const canonicalOverlap = overlapByCanonical.get(original);
    const overlappingPair = supersededOverlap ?? canonicalOverlap;
    const bothOverlapMembersPresent = overlappingPair && files.includes(overlappingPair.canonical) && files.includes(overlappingPair.superseded);
    const anchor = bothOverlapMembersPresent ? overlappingPair.normalizedAnchor : original;
    const apply = !bothOverlapMembersPresent || original === anchor;
    const appliedFrom = apply ? (overlappingPair?.canonical ?? original) : null;
    if (apply) {
      const canonicalSource = path.join(source, appliedFrom);
      await cp(canonicalSource, destinationFile);
    }
    const sourceSha256 = await digest(sourceFile);
    const normalizedSha256 = apply ? await digest(destinationFile) : null;
    if (apply && sourceSha256 !== normalizedSha256) throw new Error(`Checksum mismatch for ${original}`);
    mapping.push({
      original, normalized, sha256: sourceSha256,
      canonical: overlappingPair?.canonical ?? original,
      supersededMigration: overlappingPair?.superseded ?? null,
      normalizedAnchor: bothOverlapMembersPresent ? anchor : original,
      appliedFrom,
      dependencyOrder: overlappingPair?.dependencyOrder ?? (groupDisposition ? groupDisposition.order.indexOf(original) + 1 : 1),
      disposition: bothOverlapMembersPresent ? (apply ? "canonical-body-at-reviewed-dependency-slot" : "exact-duplicate-slot-skipped") : (groupDisposition ? "distinct-body-preserved" : "unique"),
      apply,
      reason: overlappingPair?.reason ?? groupDisposition?.reason ?? "Unique body; preserved and applied.",
    });
  }
  const pairedOverlaps = reviewedOverlaps.filter(row => files.includes(row.canonical) && files.includes(row.superseded)).length;
  const expectedApplyCount = files.length - pairedOverlaps;
  const actualApplyCount = (await readdir(destination)).filter(file => file.endsWith(".sql")).length;
  if (mapping.length !== files.length || new Set(mapping.map(row => row.original)).size !== files.length || actualApplyCount !== expectedApplyCount) throw new Error("Migration omission, duplication, or unexpected apply count detected");
  const overlapAudit = await Promise.all(reviewedOverlaps.map(async row => ({
    ...row,
    canonicalSha256: files.includes(row.canonical) ? await digest(path.join(source, row.canonical)) : null,
    supersededSha256: files.includes(row.superseded) ? await digest(path.join(source, row.superseded)) : null,
  })));
  await writeFile(mappingFile, JSON.stringify({ generatedFor: "disposable-ci-rehearsal", reviewedVersionGroups: reviewedDispositions, reviewedOverlaps: overlapAudit, reviewedForwardCorrections, migrations: mapping }, null, 2) + "\n");
  return mapping;
}

if (process.env.NORMALIZE_CI_MIGRATIONS_CLI === "1") {
  const [source, destination, mappingFile] = process.argv.slice(2);
  if (!source || !destination || !mappingFile) throw new Error("usage: normalize-ci-migrations.mjs SOURCE DESTINATION MAPPING_JSON");
  normalizeMigrations(source, destination, mappingFile)
    .then(mapping => console.log(`Normalized ${mapping.length} migrations into ${destination}`))
    .catch(error => { console.error(error); process.exitCode = 1; });
}
