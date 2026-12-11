import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../app/app/[businessSlug]/marketing/bundles/actions.ts",import.meta.url),"utf8");
const migration=readFileSync(new URL("../supabase/migrations/20261202000800_transactional_rental_package_admin.sql",import.meta.url),"utf8");

test("package mutations expose a non-redirecting canonical save path",()=>{
 assert.match(source,/export async function mutateBundle/);
 assert.match(source,/Promise<PackageMutationResult>/);
 const body=source.slice(source.indexOf("export async function mutateBundle"),source.indexOf("export async function saveBundle"));
 assert.doesNotMatch(body,/redirect\(/);
 assert.match(body,/await adminContext\(slug\)/);
 assert.match(source,/canManageBusiness\(role\)/);
 assert.match(source,/p_business:context.business.id/);
 assert.match(migration,/business_id=p_business for update/);
 assert.match(source,/Rental package mutation failed/);
 assert.match(source,/requestId/);
});

test("legacy form save remains a compatibility redirect wrapper",()=>{
 const wrapper=source.slice(source.indexOf("export async function saveBundle"));
 assert.match(wrapper,/await mutateBundle\(slug,data\)/);
 assert.match(wrapper,/redirect\(/);
});

test("package lifecycle mutations are canonical, tenant-scoped, and non-redirecting",()=>{
 for(const name of ["mutateDuplicateBundle","mutatePackageStatus","mutatePackagePresentation"])assert.match(source,new RegExp(`export async function ${name}`));
 const canonical=source.slice(source.indexOf("export async function mutateDuplicateBundle"),source.indexOf("export async function duplicateBundle"));
 assert.match(canonical,/transact\(await adminContext\(slug\)/);
 assert.match(migration,/b.image_url,false,false/);
 assert.match(migration,/checkout_upsell_eligible and next_status='published'/);
 assert.match(migration,/b.status<>'published'/);
 assert.match(migration,/display_order=coalesce/);
 assert.doesNotMatch(canonical,/redirect\(/);
});
