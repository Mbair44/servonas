import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";
test("Local SEO uses the authorized safe connection loader for the RLS-private table",async()=>{
 const [page,helper,migration]=await Promise.all([
  readFile(new URL("../app/app/[businessSlug]/marketing/seo/page.tsx",import.meta.url),"utf8"),
  readFile(new URL("../lib/googleBusinessConnection.ts",import.meta.url),"utf8"),
  readFile(new URL("../supabase/migrations/20260807000300_google_business_profile_connections.sql",import.meta.url),"utf8")]);
 assert.match(page,/loadSafeGoogleBusinessConnection\(business\.id\)/);assert.doesNotMatch(page,/from\("business_google_profile_connections"\)/);assert.match(helper,/getSupabaseAdmin\(\)/);assert.match(helper,/status,location_title,google_account_id,google_location_id,retry_after_at/);assert.match(migration,/enable row level security/);
});
