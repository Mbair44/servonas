import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

test("mobile push cron fails closed when Supabase admin configuration is unavailable",async()=>{
 const [route,admin]=await Promise.all([
  readFile(new URL("../app/api/cron/mobile-inbound-push/route.ts",import.meta.url),"utf8"),
  readFile(new URL("../lib/supabaseAdmin.ts",import.meta.url),"utf8"),
 ]);
 assert.match(admin,/if \(!url \|\| !key\) return null/);
 assert.match(route,/if\(!db\)return NextResponse\.json\(\{error:"Unavailable"\},\{status:503\}\)/);
 assert.match(route,/if\(!isAuthorizedCronRequest\(request,"mobile-inbound-push"\)\)/);
});
