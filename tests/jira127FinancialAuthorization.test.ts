import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {pathToFileURL} from "node:url";
import {canManageFinancials} from "../lib/access";

const read = (path: string) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("Jira 127 migration separates assignment from employee collection authority", async () => {
  const migration = await read("supabase/migrations/20261209000700_jira127_financial_authorization.sql");
  assert.match(migration, /can_collect_cash_check boolean not null default false/);
  assert.match(migration, /can_collect_assigned_job_payment/);
  assert.match(migration, /t\.can_collect_cash_check/);
  assert.match(migration, /p_method not in\('cash','check'\)/);
  assert.match(migration, /p_amount>v_invoice\.balance_due_cents/);
  assert.match(migration, /authorized_amount_cents/);
  assert.doesNotMatch(migration, /grand_total_cents.*balance_due_cents/);
  assert.match(migration, /technician_collection_receipt_context/);
  assert.match(migration, /allow_partial_payments/);
  assert.match(migration, /idempotency_key/);
  assert.match(migration, /drop policy if exists "assigned technicians read job invoices"/);
  assert.match(migration, /drop policy if exists "assigned technicians read job payments"/);
  assert.match(migration, /revoke all on function public\.technician_generate_job_invoice/);
});

test("collection permission is owner/admin-only, audited, and present in the existing employee profile workflow", async () => {
  const migration = await read("supabase/migrations/20261209000800_jira127_collection_permission_workflow.sql");
  const actions = await read("app/app/[businessSlug]/team/actions.ts");
  const page = await read("app/app/[businessSlug]/team/[employeeId]/page.tsx");
  const form = await read("components/EmployeeForm.tsx");
  assert.match(migration, /set_employee_collection_permission/);
  assert.match(migration, /has_business_role\(p_business_id,array\['owner','admin'\]\)/);
  assert.match(migration, /guard_collection_permission_change/);
  assert.match(migration, /business_activity/);
  assert.match(actions, /set_employee_collection_permission/);
  assert.match(page, /collectionPermission/);
  assert.match(form, /Allow cash\/check collection/);
  assert.match(form, /Does not grant access to business financials, pricing, refunds or card processing/);
});

test("financial routes use owner/admin financial authorization", async () => {
  const invoicePage = await read("app/app/[businessSlug]/invoices/page.tsx");
  const invoiceActions = await read("app/app/[businessSlug]/invoices/actions.ts");
  const customerPage = await read("app/app/[businessSlug]/customers/[customerId]/page.tsx");
  assert.match(invoicePage, /canManageFinancials/);
  assert.match(invoiceActions, /canManageFinancials/);
  assert.match(customerPage, /financialReader=canManageFinancials/);
  assert.match(customerPage, /financialReader\?supabase\.from\("invoices"/);
  assert.match(customerPage, /financialReader\?"id,job_number,title/);
  assert.doesNotMatch(customerPage, /supabase\.from\("customers"\)\.select\("\*"\)/);
});

test("application boundary denies restricted roles before job financial fields are selected", async () => {
  assert.equal(canManageFinancials("owner"), true);
  assert.equal(canManageFinancials("admin"), true);
  for (const role of ["manager", "staff", "technician", "employee"]) assert.equal(canManageFinancials(role), false);
  const list = await read("app/app/[businessSlug]/jobs/page.tsx");
  const detail = await read("app/app/[businessSlug]/jobs/[jobId]/page.tsx");
  assert.match(list, /const jobFields=financialAccess\?/);
  assert.match(list, /financialAccess&&<strong role="cell">\{money\(job\.total_amount\)\}/);
  assert.match(detail, /const jobFields=financialAccess\?/);
  assert.match(detail, /technician_operational_payment_summary_v2/);
  assert.doesNotMatch(detail, /job\.payment_status\.replaceAll/);
});

test("technician invoice creation and pricing are no longer application actions", async () => {
  const actions = await read("app/tech/actions.ts");
  assert.match(actions, /Invoice\+creation\+and\+pricing\+require\+office\+authorization/);
  assert.match(actions, /Invoice\+pricing\+requires\+office\+authorization/);
  assert.match(actions, /Invoice\+presentation\+requires\+office\+authorization/);
  const technicianPage = await read("app/tech/jobs/[jobId]/page.tsx");
  assert.doesNotMatch(technicianPage, /generateTechnicianInvoice|addTechnicianInvoiceItem|presentTechnicianInvoice/);
  assert.match(technicianPage, /authorizedAmountCents|authorized_amount_cents/);
});

test("v2 payment contract fails closed and is integrated into native mobile", async () => {
  const migration = await read("supabase/migrations/20261212000100_jira127_operational_payment_summary_v2.sql");
  const mobileRoute = await read("app/api/v1/mobile/businesses/[businessId]/jobs/[jobId]/route.ts");
  const mobileContract = await read("packages/shared/src/mobile-api/contracts.ts");
  const mobileScreen = await read("apps/mobile/app/(protected)/jobs/[businessId]/[jobId].tsx");
  for (const state of ["no_payment_required", "fully_paid", "outstanding_balance", "payment_required_before_delivery", "office_attention_required", "financial_state_unavailable"]) assert.match(migration, new RegExp(state));
  assert.match(migration, /technician_operational_payment_summary_v2/);
  assert.match(migration, /coalesce\(v_state,'financial_state_unavailable'\)/);
  assert.match(mobileRoute, /technician_operational_payment_summary_v2/);
  assert.match(mobileContract, /collectionAuthorized/);
  assert.match(mobileScreen, /Unable to verify payment/);
});

test("RLS boundary removes manager financial policies and preserves owner/admin policies", async () => {
  const migration = await read("supabase/migrations/20261212000100_jira127_operational_payment_summary_v2.sql");
  assert.match(migration, /drop policy if exists %I/);
  assert.match(migration, /authorized administrators read invoices/);
  assert.match(migration, /authorized administrators read payments/);
  assert.match(migration, /authorized administrators manage estimate fees/);
  assert.match(migration, /authorized administrators manage customer billing profiles/);
  assert.match(migration, /drop policy if exists "office manages customer billing profiles"/);
  assert.match(migration, /drop policy if exists "financial office deletes draft estimate lines"/);
});

test("permission audit records actor and affected employee", async () => {
  const migration = await read("supabase/migrations/20261209000800_jira127_collection_permission_workflow.sql");
  assert.match(migration, /actor_user_id/);
  assert.match(migration, /'employee',p_employee_id/);
  assert.match(migration, /employee_collection_permission_(granted|revoked)/);
});

test("Jira 127 SQL authorization harness uses valid PostgreSQL catalog columns and signatures", async () => {
  const assertions = await read("scripts/jira127_financial_authorization_assertions.sql");
  const postverify = await read("scripts/jira127_financial_postverify.sql");
  assert.match(assertions, /policyname/);
  assert.doesNotMatch(assertions, /polname/);
  assert.match(assertions, /p_amount bigint, p_method text, p_received_at timestamp with time zone/);
  assert.match(postverify, /policyname/);
  assert.doesNotMatch(postverify, /polname/);
  assert.match(postverify, /technician_record_job_payment\(uuid,bigint,text,timestamptz,text,text\)/);
});

test("financial_collected_payments guard accepts the exact historical PostgreSQL wrapper and verifies delegation", {skip:!process.env.PGLITE_RUNTIME}, async () => {
  const historical=await read("supabase/migrations/20260916000100_fix_financial_dashboard_and_sales_details.sql");
  const current=await read("supabase/migrations/20261214000100_jira127_production_financial_authorization.sql");
  const wrapper=historical.match(/create or replace function public\.financial_collected_payments\(p_business_id uuid\)[\s\S]*?as \$\$([\s\S]*?)\$\$;/i);
  assert.ok(wrapper,"effective historical SQL wrapper must be present");
  assert.match(wrapper[1].trim(),/financial_collected_payment_details\(p_business_id\) d;$/i);
  assert.match(current,/regexp_replace\(regexp_replace\(lower\(p\.prosrc\),'\[\[:space:\]\]','','g'\),';\$',''\)/);
  assert.match(current,/wrapper_body<>'selectd\.amount_cents,d\.refunded_amount_cents,d\.collected_atfrompublic\.financial_collected_payment_details\(p_business_id\)d'/);

  const {PGlite}=await import(pathToFileURL(process.env.PGLITE_RUNTIME!).href);
  const db=new PGlite();
  try{
    await db.exec(`create function public.financial_collected_payment_details(p_business_id uuid) returns table(amount_cents bigint,refunded_amount_cents bigint,collected_at timestamptz) language plpgsql security invoker as $$ begin if coalesce(current_setting('test.financial_role',true),'') not in ('owner','admin','service_role') then raise exception 'Financial dashboard denied' using errcode='42501'; end if; return; end $$;`);
    const start=historical.indexOf("create or replace function public.financial_collected_payments(");
    const end=historical.indexOf("$$;",start)+3;
    assert.ok(start>=0&&end>start,"historical wrapper DDL bounds must be found");
    await db.exec(historical.slice(start,end));
    const result=await db.query(`select l.lanname,p.prosecdef,regexp_replace(regexp_replace(lower(p.prosrc),'[[:space:]]','','g'),';$','') as normalized_body,regexp_replace(lower(p.prosrc),'[[:space:]]','','g') as stored_body from pg_proc p join pg_language l on l.oid=p.prolang where p.oid='public.financial_collected_payments(uuid)'::regprocedure`);
    const row=result.rows[0] as {lanname:string;prosecdef:boolean;normalized_body:string;stored_body:string}|undefined;
    assert.ok(row);
    assert.equal(row.lanname,"sql");
    assert.equal(row.prosecdef,false);
    assert.equal(row.normalized_body,"selectd.amount_cents,d.refunded_amount_cents,d.collected_atfrompublic.financial_collected_payment_details(p_business_id)d");
    assert.ok(row.stored_body===row.normalized_body||row.stored_body===`${row.normalized_body};`,"only an optional terminal semicolon may differ across PostgreSQL-compatible catalog implementations");
    assert.match(wrapper[1].trim(),/;$/,"historical PostgreSQL function source includes its final SQL statement semicolon");
    const productionShape=await db.query(`select regexp_replace(regexp_replace(lower($1),'[[:space:]]','','g'),';$','') as normalized_body`,[wrapper[1]]);
    assert.equal(productionShape.rows[0]?.normalized_body,row.normalized_body,"the PostgreSQL prosrc form with its stored terminal semicolon normalizes to the PGlite body");
    await db.query(`select set_config('test.financial_role','manager',false)`);
    await assert.rejects(db.query(`select * from public.financial_collected_payments('00000000-0000-0000-0000-000000000001')`),{code:"42501"});
    for(const role of ["owner","admin","service_role"]){
      await db.query(`select set_config('test.financial_role',$1,false)`,[role]);
      const allowed=await db.query(`select * from public.financial_collected_payments('00000000-0000-0000-0000-000000000001')`);
      assert.equal(allowed.rows.length,0,`${role} can reach the delegated protected function`);
    }
  }finally{await db.close();}
});
