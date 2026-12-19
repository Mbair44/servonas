import assert from "node:assert/strict";
import test from "node:test";
import {readFile} from "node:fs/promises";

const read=(path:string)=>readFile(new URL(`../${path}`,import.meta.url),"utf8");

test("anonymous website-first drafts are backed by a dedicated server-side table and rpc",async()=>{
 const migration=await read("supabase/migrations/20260826000100_website_builder_anonymous_drafts.sql");
 assert.match(migration,/create table if not exists public\.website_builder_drafts/i);
 assert.match(migration,/token_hash text not null unique/i);
 assert.match(migration,/current_step text not null default 'business'/i);
 assert.match(migration,/create or replace function public\.create_anonymous_website_first_workspace/i);
});

test("new website-first workspaces require verified authentication",async()=>{
 const [onboarding,actions,migration]=await Promise.all([
  read("app/onboarding/page.tsx"),read("app/onboarding/actions.ts"),
  read("supabase/migrations/20261219172426_secure_self_service_provisioning.sql")
 ]);
 assert.match(onboarding,/Verify your account to continue/);
 assert.match(actions,/if\(!user\|\|!user\.email_confirmed_at\)return/);
 assert.match(actions,/const rpcName="create_website_first_workspace"/);
 assert.match(migration,/revoke all on function public\.provision_website_builder_draft/);
});

test("existing anonymous drafts retain protected claim and preview support",async()=>{
 const [migration,draftLib]=await Promise.all([
  read("supabase/migrations/20261218000100_secure_website_draft_claim.sql"),read("lib/websiteBuilderDraft.ts")
 ]);
 assert.match(migration,/email_confirmed_at is not null/);
 assert.match(migration,/for update/);
 assert.match(draftLib,/servonas_website_builder_draft/);
 assert.match(draftLib,/claimWebsiteBuilderDraftForUser/);
});

test("generated anonymous previews render through a draft-only public preview route",async()=>{
 const [preview,route]=await Promise.all([read("components/WebsiteFirstPreview.tsx"),read("app/sites/preview/[siteSlug]/page.tsx")]);
 assert.match(preview,/accountRequired/);
 assert.match(preview,/\/sites\/preview\/\$\{website\?\.public_slug\?\?businessSlug\}/);
 assert.match(preview,/Create My Free Account/);
 assert.match(preview,/Already have an account\? Sign in/);
 assert.match(route,/loadWebsiteBuilderDraftForBusinessSlug/);
 assert.match(route,/preview\/>/);
});

test("sign in and auth callback claim an anonymous draft and return to the generated website",async()=>{
 const [authActions,callback]=await Promise.all([read("app/auth/actions.ts"),read("app/auth/callback/route.ts")]);
 assert.match(authActions,/claimWebsiteBuilderDraftForUser/);
 assert.match(authActions,/website is saved! You can keep editing or publish when you're ready\./i);
 assert.match(callback,/claimWebsiteBuilderDraftForUser/);
 assert.match(callback,/\/onboarding\?business=\$\{encodeURIComponent\(claimed\.businessSlug\)\}&websiteStep=preview/);
});

test("legacy website-first landing and demo pages send visitors into onboarding instead of signup",async()=>{
 const [landing,demo,pestDemo,rentalsDemo]=await Promise.all([
  read("app/pest-control-website/page.tsx"),
  read("components/WebsiteIndustryDemo.tsx"),
  read("app/demo/pest-control/page.tsx"),
  read("app/demo/event-party-rentals/page.tsx"),
 ]);
 assert.match(landing,/return `\/onboarding\?\$\{query\}`;/);
 assert.match(demo,/Link href=\{`\/onboarding\?\$\{query\}`\}/);
 assert.match(pestDemo,/Link href=\{`\/onboarding\?\$\{query\}`\}/);
 assert.match(rentalsDemo,/Link href=\{`\/onboarding\?\$\{query\}`\}/);
});
