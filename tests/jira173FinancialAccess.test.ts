import test from "node:test";
import assert from "node:assert/strict";
import {financialDashboardEnabled,visibleFinancialDashboard} from "../apps/mobile/lib/dashboard-financial-access";
import {defaultLayout,widgets} from "../apps/mobile/lib/dashboard-layout";
import type {Workspace,MobileFinancialDashboard} from "@servonas/shared";
const workspace={id:"a",displayName:"A",membershipRole:"owner",technicianEligible:false,availableCapabilities:["operational_dashboard","financial_dashboard"]} as Workspace;
const layout=defaultLayout([...widgets]).map(w=>w.id==="financial"?{...w,visible:true}:w);
const data={schemaVersion:1,available:true,currency:"USD"} as MobileFinancialDashboard;
test("only currently authorized workspace capabilities with the widget enabled fetch",()=>{
 assert.equal(financialDashboardEnabled(workspace,layout,[...widgets]),true);
 assert.equal(financialDashboardEnabled({...workspace,membershipRole:"admin"},layout,[...widgets]),true);
 assert.equal(financialDashboardEnabled({...workspace,membershipRole:"manager"},layout,[...widgets]),true);
 assert.equal(financialDashboardEnabled({...workspace,membershipRole:"manager",availableCapabilities:["operational_dashboard"]},layout,[...widgets]),false);
 assert.equal(financialDashboardEnabled({...workspace,membershipRole:"staff"},layout,[...widgets]),false);
 assert.equal(financialDashboardEnabled(workspace,defaultLayout([...widgets]),[...widgets]),false);
 assert.equal(financialDashboardEnabled(workspace,layout,widgets.filter(w=>w!=="financial")),false);
});
test("revocation, switching, background and failed revalidation hide cached values",()=>{
 const query={isFetching:false,isError:false,data};
 assert.equal(visibleFinancialDashboard(true,true,query),data);
 assert.equal(visibleFinancialDashboard(false,true,query),null);
 assert.equal(visibleFinancialDashboard(true,false,query),null);
 assert.equal(visibleFinancialDashboard(true,true,{...query,isFetching:true}),null);
 assert.equal(visibleFinancialDashboard(true,true,{...query,isError:true}),null);
});
import {dashboardPreferenceWriteSchema,mobileFinancialDashboardSchema} from "../packages/shared/src/index";
test("preference schema version and unavailable financial values are enforced",()=>{
 assert.equal(dashboardPreferenceWriteSchema.safeParse({schemaVersion:2,layout,expectedRevision:null}).success,false);
 assert.equal(dashboardPreferenceWriteSchema.safeParse({schemaVersion:1,layout,expectedRevision:null}).success,true);
 const unavailable={schemaVersion:1,available:false,timezone:"UTC",asOfDate:"2026-12-20",currency:null,
  collectedTodayCents:null,collectedMonthCents:null,outstandingCents:null,bookedMonthCents:null,confirmedMonthCount:null,upcoming30DayCents:null};
 assert.equal(mobileFinancialDashboardSchema.safeParse(unavailable).success,true);
 assert.equal(mobileFinancialDashboardSchema.safeParse({...unavailable,collectedTodayCents:0}).success,false);
});
