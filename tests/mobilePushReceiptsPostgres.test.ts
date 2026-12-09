import test from "node:test";
import {execFileSync} from "node:child_process";
import {existsSync} from "node:fs";
const pgBin=process.env.PG_BIN_DIR||"/opt/homebrew/opt/postgresql@16/bin";
test("PostgreSQL receipt reconciliation enforces leases, exhaustion, idempotency, tenants, and device deactivation",{skip:process.env.RUN_POSTGRES_INTEGRATION!=="1"||!existsSync(`${pgBin}/psql`)},()=>{
 execFileSync("bash",["scripts/test-mobile-push-receipt-reconciliation.sh"],{stdio:"inherit",env:{...process.env,PG_BIN_DIR:pgBin}});
});
