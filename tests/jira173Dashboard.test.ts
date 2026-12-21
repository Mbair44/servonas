import test from "node:test";
import assert from "node:assert/strict";
import {defaultLayout,eligibleWidgets,readLayout,moveWidget,dashboardKey,nextAssignedJob} from "../apps/mobile/lib/dashboard-layout";
import type {Workspace,AssignedJobSummary} from "@servonas/shared";
const workspace=(role:Workspace["membershipRole"],caps:Workspace["availableCapabilities"]):Workspace=>({
 id:"11111111-1111-4111-8111-111111111111",displayName:"Test",membershipRole:role,technicianEligible:role==="staff",availableCapabilities:caps
});
test("dashboard widgets require current workspace capabilities and financial role",()=>{
 assert.deepEqual(eligibleWidgets(workspace("staff",["assigned_jobs_read"])),[]);
 assert.deepEqual(eligibleWidgets(workspace("manager",["operational_dashboard"])),["operations","attention","upcoming","workforce"]);
 assert.ok(!eligibleWidgets(workspace("manager",["operational_dashboard","financial_dashboard"])).includes("financial"));
 assert.ok(eligibleWidgets(workspace("admin",["operational_dashboard","financial_dashboard"])).includes("financial"));
});
test("layout restoration discards revoked, invalid and duplicate widgets",()=>{
 const allowed=eligibleWidgets(workspace("manager",["operational_dashboard"]));
 const layout=readLayout(JSON.stringify([{id:"financial",visible:true},{id:"upcoming",visible:false},{id:"upcoming",visible:true},{id:"bad",visible:true}]),allowed);
 assert.deepEqual(layout.map(e=>e.id),["upcoming","operations","attention","workforce"]);
 assert.equal(layout[0].visible,false);
 assert.deepEqual(readLayout("{broken",allowed),defaultLayout(allowed));
});
test("reordering is immutable and stays within eligible bounds",()=>{
 const layout=defaultLayout(["operations","attention","upcoming"]);
 assert.deepEqual(moveWidget(layout,"attention",-1).map(e=>e.id),["attention","operations","upcoming"]);
 assert.deepEqual(layout.map(e=>e.id),["operations","attention","upcoming"]);
 assert.deepEqual(moveWidget(layout,"operations",-1),layout);
});
test("preference keys isolate users and workspaces",()=>{
 assert.notEqual(dashboardKey("a","one"),dashboardKey("a","two"));
 assert.notEqual(dashboardKey("a","one"),dashboardKey("b","one"));
});
const job=(n:number,status:AssignedJobSummary["status"],startsAt:string|null):AssignedJobSummary=>({
 id:String(n),businessId:"b",jobNumber:n,title:"Job",status,priority:"normal",startsAt,arrivalWindowStart:null,arrivalWindowEnd:null,customerDisplayName:null,serviceName:null,serviceAddress:null,assignmentRole:"primary"
});
test("active assignment wins, terminal jobs are excluded and upcoming is ordered",()=>{
 const current=job(4,"in_progress",null),early=job(2,"scheduled","2026-12-20T10:00:00Z"),late=job(3,"scheduled","2026-12-21T10:00:00Z");
 assert.equal(nextAssignedJob(current,[early],[late]),current);
 assert.equal(nextAssignedJob(null,[job(1,"completed","2026-12-19T10:00:00Z"),late],[early]),early);
 assert.equal(nextAssignedJob(null,[],[]),null);
});

import {bookingStatusLabel} from "../apps/mobile/lib/presentation";
test("booking status labels are readable and preserve unknown statuses",()=>{
 assert.equal(bookingStatusLabel("pending_payment"),"Awaiting payment");
 assert.equal(bookingStatusLabel("cancelled"),"Canceled");
 assert.equal(bookingStatusLabel("partially_paid"),"Partially paid");
 assert.equal(bookingStatusLabel("custom_state"),"Custom State");
});
