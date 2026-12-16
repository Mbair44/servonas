import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
try {
  for (const path of [
    "scripts/jira171_fixture.sql",
    "supabase/migrations/20261217000100_jira171_booking_confirmation_events.sql",
    "scripts/jira171_behavioral.sql",
  ]) {
    const sql = (await readFile(path, "utf8")).replace(/^\\set .*$/gm, "");
    await db.exec(sql);
    console.log("Completed", path);
  }
  const result = await db.query("select count(*)::int as events from booking_confirmation_events");
  console.log("Behavioral assertions completed. Events:", result.rows[0].events);
  console.log("Multi-session concurrency requires scripts/test-jira171-postgres.sh.");
} catch (error) {
  console.error("PostgreSQL validation failed:", error.message, error.where ?? "");
  process.exitCode = 1;
} finally {
  await db.close();
}
