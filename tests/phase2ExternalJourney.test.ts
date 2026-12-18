import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";

test("external setup routes to rentals without requiring website branding or publication",async()=>{
 const read=(path:string)=>readFile(path,"utf8");
 const [workspace,actions,launch]=await Promise.all([
  read("components/RentalSetupWorkspace.tsx"),read("app/setup/actions.ts"),
  read("supabase/migrations/20261218150100_phase2d_website_launch.sql")
 ]);
 assert.match(actions,/journey==="external"\?"&step=3":""/);
 assert.match(workspace,/Math\.max\(external\?3:2/);
 assert.match(workspace,/external&&step===4[\s\S]*?step=3/);
 assert.match(workspace,/\{step===2&&!external&&/);
 assert.match(workspace,/\{!external&&siteData&&/);
 assert.match(workspace,/action=\{saveSetupRental\}/);
 assert.match(workspace,/action=\{reviewSetupRental\}/);
 assert.match(workspace,/action=\{enableSetupBooking\}/);
 assert.match(launch,/Review rental safety and booking details first/);
});
