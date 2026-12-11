import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

const duplicateOrder = new Map([
  ["20261208000300", ["20261208000300_booking_amendment_lifecycle_permissions.sql", "20261208000300_mobile_push_receipt_reconciliation.sql"]],
  ["20261208000400", ["20261208000400_fix_mixed_checkout_setup_null_reconciliation.sql", "20261208000400_mobile_push_rpc_privilege_hardening.sql"]],
  ["20261209000100", ["20261209000100_booking_amendment_persistent_lifecycle.sql", "20261209000100_timekeeping_employee_settings_read.sql"]],
  ["20261209000500", ["20261209000500_jira126_rental_operations.sql", "20261209000500_mobile_push_receipt_acl_and_diagnostics.sql"]],
  ["20261210000100", ["20261210000100_jira126_operation_reconciliation.sql", "20261210000100_fix_mixed_invoice_setup_quote_handoff.sql"]],
  ["20261210000600", ["20261210000600_jira126_assignment_reconciliation_consolidation.sql", "20261210000600_ticket39_setup_amendment_evidence.sql"]],
  ["20261210000700", ["20261210000700_jira126_activity_attribution_correction.sql", "20261210000700_ticket39_amendment_evidence_write_paths.sql"]],
  ["20261210000800", ["20261210000800_jira126_timeline_event_types.sql", "20261210000800_ticket39_atomic_setup_amendment_commit.sql"]],
]);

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
      if (!explicit || explicit.length !== group.length || explicit.some(file => !group.includes(file))) throw new Error(`Unordered duplicate migration group ${v}`);
      ordered.push(...explicit);
    } else ordered.push(...group);
  }
  await mkdir(destination, { recursive: true });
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
    await cp(sourceFile, destinationFile);
    const sourceSha256 = await digest(sourceFile), normalizedSha256 = await digest(destinationFile);
    if (sourceSha256 !== normalizedSha256) throw new Error(`Checksum mismatch for ${original}`);
    mapping.push({ original, normalized, sha256: sourceSha256 });
  }
  if (mapping.length !== files.length || new Set(mapping.map(row => row.original)).size !== files.length) throw new Error("Migration omission or duplication detected");
  await writeFile(mappingFile, JSON.stringify({ generatedFor: "disposable-ci-rehearsal", migrations: mapping }, null, 2) + "\n");
  return mapping;
}

if (process.env.NORMALIZE_CI_MIGRATIONS_CLI === "1") {
  const [source, destination, mappingFile] = process.argv.slice(2);
  if (!source || !destination || !mappingFile) throw new Error("usage: normalize-ci-migrations.mjs SOURCE DESTINATION MAPPING_JSON");
  normalizeMigrations(source, destination, mappingFile)
    .then(mapping => console.log(`Normalized ${mapping.length} migrations into ${destination}`))
    .catch(error => { console.error(error); process.exitCode = 1; });
}
