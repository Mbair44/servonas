import test from "node:test";
import assert from "node:assert/strict";
import {holdFinancialIntegrityBuild} from "../scripts/hold-financial-integrity-release.mjs";
test("main waits for schema verification and approval for the exact commit",()=>{
 const main={VERCEL_GIT_COMMIT_REF:"main",VERCEL_GIT_COMMIT_SHA:"candidate"};
 assert.equal(holdFinancialIntegrityBuild(main),true);
 assert.equal(holdFinancialIntegrityBuild({...main,FINANCIAL_INTEGRITY_SCHEMA_READY:"20261226172117",FINANCIAL_INTEGRITY_APPROVED_COMMIT:"older"}),true);
 assert.equal(holdFinancialIntegrityBuild({...main,FINANCIAL_INTEGRITY_SCHEMA_READY:"20261226172117",FINANCIAL_INTEGRITY_APPROVED_COMMIT:"candidate"}),false);
 assert.equal(holdFinancialIntegrityBuild({...main,VERCEL_GIT_COMMIT_MESSAGE:"[hold-legacy-manage-release]",FINANCIAL_INTEGRITY_SCHEMA_READY:"20261226172117",FINANCIAL_INTEGRITY_APPROVED_COMMIT:"candidate"}),true);
 assert.equal(holdFinancialIntegrityBuild({}),true);
 assert.equal(holdFinancialIntegrityBuild({VERCEL_GIT_COMMIT_REF:"other",VERCEL_ENV:"production"}),true);
 assert.equal(holdFinancialIntegrityBuild({VERCEL_GIT_COMMIT_REF:"preview",VERCEL_ENV:"preview"}),false);
});
