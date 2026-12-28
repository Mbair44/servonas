import assert from "node:assert/strict";
import test from "node:test";
import {activeNavigationGroup,parseExpandedGroups,routeIsActive,visibleNavigation,workspaceNavigation} from "../lib/workspaceNavigation.ts";

test("navigation uses grouped labels without changing routes",()=>{
 const items=workspaceNavigation("acme",{financialAccess:true});
 const customers=items.find(item=>item.id==="customers")!;
 const operations=items.find(item=>item.id==="operations")!;
 const workforce=items.find(item=>item.id==="workforce")!;
 const marketing=items.find(item=>item.id==="marketing")!;
 const settings=visibleNavigation(items).find(item=>item.id==="settings")!;
 assert.deepEqual(customers.children?.map(item=>[item.label,item.href]),[
  ["Customers","/app/acme/customers"],
  ["Reviews","/app/acme/reviews"],
  ["Calls","/app/acme/calls"],
  ["Campaigns","/app/acme/customers/campaigns"],
 ]);
 assert.deepEqual(operations.children?.map(item=>[item.label,item.href]),[
  ["Schedule","/app/acme/schedule"],
  ["Dispatch","/app/acme/dispatch"],
  ["Jobs","/app/acme/jobs"],
  ["Services & Pricing","/app/acme/price-book"],
  ["Invoices","/app/acme/invoices"],
  ["Payment failures","/app/acme/financials/payment-failures"],
  ["Revenue Reconciliation","/app/acme/financials/reconciliation"],
 ]);
 assert.deepEqual(workforce.children?.map(item=>[item.label,item.href]),[
  ["Team","/app/acme/team"],
  ["Time Clock","/app/acme/time-clock"],
  ["Timecards","/app/acme/timecards"],
  ["Recruiting","/app/acme/recruiting"],
  ["Field App","/tech"],
 ]);
 assert.deepEqual(marketing.children?.map(item=>[item.label,item.href]),[
  ["Funnel","/app/acme/marketing/funnel"],
  ["Smart Upsells","/app/acme/marketing/smart-upsells"],
  ["Traffic Timing","/app/acme/marketing/traffic-timing"],
  ["Discounts","/app/acme/marketing/discounts"],
  ["Promotions","/app/acme/marketing/promotions"],
  ["Giveaways","/app/acme/marketing/giveaways"],
  ["Google Ads","/app/acme/marketing/google-ads"],
  ["Meta Ads","/app/acme/marketing/meta-ads"],
  ["Local SEO","/app/acme/marketing/seo"],
 ]);
 assert.deepEqual(settings.children?.map(item=>[item.label,item.href]),[
  ["General","/app/acme/settings"],
  ["Website","/app/acme/settings/website"],
  ["Operations","/app/acme/settings/operations"],
  ["Billing","/app/acme/settings/billing"],
  ["Communications","/app/acme/settings/communications"],
  ["Employees","/app/acme/settings/employees"],
 ]);
 const poolSettings=visibleNavigation(workspaceNavigation("acme",{poolService:true})).find(item=>item.id==="settings")!;
 assert.equal(poolSettings.children?.at(-1)?.label,"Pool Service");
 const inventory=items.find(item=>item.id==="assets")?.children?.find(item=>item.id==="inventory");
 assert.equal(inventory?.visible,false);
});

test("nested routes activate their item and parent group",()=>{
 const items=workspaceNavigation("acme");
 const jobs=items.find(item=>item.id==="operations")!.children!.find(item=>item.id==="jobs")!;
 assert.equal(routeIsActive("/app/acme/jobs/123/edit",jobs),true);
 assert.equal(activeNavigationGroup("/app/acme/jobs/123/edit",items),"operations");
 assert.equal(routeIsActive("/app/acme/jobs",items[0]),false);
});

test("visibility filtering removes hidden children and empty groups",()=>{
 const filtered=visibleNavigation([
  {id:"one",label:"One",children:[{id:"hidden",label:"Hidden",href:"/hidden",visible:false}]},
  {id:"two",label:"Two",children:[{id:"shown",label:"Shown",href:"/shown"}]},
 ]);
 assert.deepEqual(filtered.map(item=>item.id),["two"]);
});

test("stored expansion parsing tolerates invalid and stale values",()=>{
 assert.deepEqual(parseExpandedGroups("not json",["sales"]),[]);
 assert.deepEqual(parseExpandedGroups('["sales","stale","sales",4]',["sales"]),["sales"]);
 assert.deepEqual(parseExpandedGroups('{"sales":true}',["sales"]),[]);
});

test("Messages is a standalone navigation item for new and existing inbox links",()=>{
 const items=workspaceNavigation("acme"),messages=items.find(item=>item.id==="messages")!;
 assert.equal(messages.label,"Messages");assert.equal(messages.href,"/app/acme/messages");assert.equal(messages.children,undefined);
 for(const path of ["/app/acme/messages","/app/acme/customers/messages"]){assert.equal(routeIsActive(path,messages),true);assert.equal(activeNavigationGroup(path,items),undefined);}
 assert.equal(activeNavigationGroup("/app/acme/customers/123",items),"customers");
 assert.equal(activeNavigationGroup("/app/acme/marketing/smart-upsells",items),"marketing");
});

test("payment failure navigation requires financial access",()=>{
 const links=(financialAccess:boolean)=>visibleNavigation(workspaceNavigation("acme",{financialAccess}))
  .find(item=>item.id==="operations")?.children??[];
 assert.equal(links(false).some(item=>item.id==="payment-failures"),false);
 assert.equal(links(true).some(item=>item.id==="payment-failures"),true);
});

test("billing settings navigation requires financial access",()=>{
 const settings=(financialAccess:boolean)=>visibleNavigation(workspaceNavigation("acme",{financialAccess}))
  .find(item=>item.id==="settings")?.children??[];
 assert.equal(settings(false).some(item=>item.id==="settings-billing"),false);
 assert.equal(settings(true).some(item=>item.id==="settings-billing"),true);
});
