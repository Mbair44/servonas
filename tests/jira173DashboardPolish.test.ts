import {test} from "node:test";
import assert from "node:assert/strict";
import {dashboardMoney,dashboardSingleColumn,metricValueSize,payableHoursLabel} from "../apps/mobile/lib/dashboard-presentation";
import {defaultLayout,eligibleWidgets,moveWidget,readLayout,widgets} from "../apps/mobile/lib/dashboard-layout";
import {palettes} from "../apps/mobile/lib/theme";
import {destinations} from "../apps/mobile/lib/destinations";
import type {Workspace} from "../packages/shared/src";

test("money retains exact cents, unavailable values and large amounts",()=>{
 assert.equal(dashboardMoney(null,"USD"),"Unavailable");
 assert.equal(dashboardMoney(0,null),"Unavailable");
 assert.equal(dashboardMoney(-1,"USD"),"Unavailable");
 assert.equal(dashboardMoney(17058,"USD"),new Intl.NumberFormat(undefined,{style:"currency",currency:"USD"}).format(170.58));
 assert.equal(dashboardMoney(900719925474000,"USD"),new Intl.NumberFormat(undefined,{style:"currency",currency:"USD"}).format(9007199254740));
 assert.ok(metricValueSize("$9,007,199,254,740.00",318,1.5,32)<32);
});
test("narrow screens and large text use one column",()=>{
 assert.equal(dashboardSingleColumn(320,1),true);
 assert.equal(dashboardSingleColumn(390,1.5),true);
 assert.equal(dashboardSingleColumn(390,1),false);
});
test("payable time is readable without changing shift timer precision",()=>{
 assert.equal(payableHoursLabel(0),"0h 0m");
 assert.equal(payableHoursLabel(8130),"2h 15m");
 assert.equal(payableHoursLabel(3600*48+59),"48h 0m");
 assert.equal(payableHoursLabel(NaN),"Unavailable");
});
test("widget ordering and permission filtering remain intact",()=>{
 const owner={membershipRole:"owner",availableCapabilities:["operational_dashboard","financial_dashboard"],technicianEligible:false} as Workspace;
 const manager={...owner,membershipRole:"manager",availableCapabilities:["operational_dashboard"]} as Workspace;
 assert.ok(eligibleWidgets(owner).includes("financial"));
 assert.ok(!eligibleWidgets(manager).includes("financial"));
 const layout=defaultLayout(widgets.slice());assert.equal(layout.find(w=>w.id==="financial")?.visible,false);
 const reordered=moveWidget(layout,"financial",-1);
 assert.deepEqual(readLayout(JSON.stringify(reordered),eligibleWidgets(owner)),reordered);
 assert.ok(!readLayout(JSON.stringify(reordered),eligibleWidgets(manager)).some(w=>w.id==="financial"));
 const tabs=destinations(owner,"office");
 assert.equal(tabs.find(t=>t.id==="bookings")?.available,false);
 assert.equal(tabs.find(t=>t.id==="team")?.available,false);
});
function contrast(a:string,b:string){
 const lum=(hex:string)=>{const rgb=hex.match(/\w\w/g)!.map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];};
 const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);
}
test("enabled navigation and metric label colors have accessible contrast",()=>{
 for(const c of Object.values(palettes)){
  assert.ok(contrast(c.tabInactive,c.card)>=4.5);
  for(const [fg,bg] of [[c.success,c.successSurface],[c.warning,c.warningSurface],[c.purple,c.purpleSurface],[c.blue,c.softBlue],[c.onPrimarySurface,c.primarySurface]])
   assert.ok(contrast(fg,bg)>=4.5,`${fg} on ${bg}`);
 }
});
