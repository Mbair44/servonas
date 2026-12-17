import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
try {
  for (const path of [
    "scripts/jira171_fixture.sql",
    "supabase/migrations/20261217000300_jira171_booking_confirmation_events.sql",
    "scripts/jira171_behavioral.sql",
    "scripts/jira171_dispatch_fixture.sql",
    "supabase/migrations/20261217000400_jira171_booking_dispatch.sql",
    "scripts/jira171_dispatch_behavioral.sql",
    "scripts/jira171_authorization_regression.sql",
    "scripts/jira171_dispatch_concurrency_setup.sql",
    "scripts/jira171_dispatch_concurrency_assert.sql",
  ]) {
    const sql = (await readFile(path, "utf8")).replace(/^\\set .*$/gm, "");
    if (path === "scripts/jira171_dispatch_concurrency_assert.sql") {
      // Sequentially validate the native harness assertions. Real concurrent
      // sessions are exercised only by test-jira171-postgres.sh.
      await db.exec("select expand_booking_push(25)");
      await db.exec("insert into jira171_claim_audit select id,'one' from claim_booking_push(1,'concurrent-one',false)");
      await db.exec("insert into jira171_claim_audit select id,'two' from claim_booking_push(1,'concurrent-two',false)");
      await db.exec(sql);
    } else if (path === "scripts/jira171_dispatch_behavioral.sql") {
      for (const statement of sql.split(/;\n(?=(?:select|update|insert|create|do|--|$))/)) {
        if (!statement.trim()) continue;
        try { await db.exec(statement); } catch (error) { console.error("Failed statement:", statement.slice(0, 400)); throw error; }
      }
      console.log("Dispatch behavioral assertions:", (sql.match(/select jira171_assert_true/g) ?? []).length);
    } else await db.exec(sql);
    console.log("Completed", path);
  }
  const result = await db.query("select count(*)::int as events from booking_confirmation_events");
  console.log("Behavioral assertions completed. Events:", result.rows[0].events);
  console.log("Multi-session concurrency requires scripts/test-jira171-postgres.sh.");
} catch (error) {
  console.error("PostgreSQL validation failed:", error.message, error.where ?? "", "position", error.position ?? "");
  process.exitCode = 1;
} finally {
  await db.close();
}
