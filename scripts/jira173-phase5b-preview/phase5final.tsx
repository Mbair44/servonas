import React from "react";
import {createRoot} from "react-dom/client";
import {RentalPrimaryAction,RentalWorkspace} from "../../apps/mobile/components/rental-workspace";
import {useAppTheme,createThemedStyles} from "../../apps/mobile/components/theme-provider";
import type {MobileRentalDetail,JobDetailData} from "../../packages/shared/src/index";
import {Pressable,StyleSheet,Text,View} from "react-native";
const params=new URLSearchParams(location.search),scenario=params.get("scenario")??"owner";
const detail:MobileRentalDetail={id:"00000000-0000-4000-8000-000000000001",jobId:"00000000-0000-4000-8000-000000000002",number:1043,status:"confirmed",timezone:"America/Phoenix",
 startsAt:"2026-12-22T18:00:00Z",endsAt:"2026-12-25T22:00:00Z",legacyDate:null,customer:{name:"Desert School Fair",phone:"(602) 555-0100",email:"fair@example.com"},
 address:"123 Example Way, Phoenix, AZ",notes:"Use the east entrance. Setup on the grass near the pavilion.",equipment:[{name:"Castle Bounce House",quantity:2},{name:"Water Slide",quantity:1}],
 accessories:[{name:"Generator",quantity:1},{name:"Banner",quantity:2}],packages:["School Fair Package"],operations:[
  {type:"delivery",status:"scheduled",startsAt:"2026-12-22T16:00:00Z",endsAt:"2026-12-22T18:00:00Z",employees:["Alex R."]},
  {type:"pickup",status:"scheduled",startsAt:"2026-12-25T22:00:00Z",endsAt:"2026-12-26T00:00:00Z",employees:["Sam K."]}],
 financial:{totalCents:145000,paidCents:45000,balanceCents:100000,status:"partially_paid"}};
const assigned=scenario==="technician"||scenario==="delivery";
if(assigned){delete detail.financial;delete detail.notes;delete detail.customer.email;detail.operations=detail.operations.slice(0,1);
 detail.operations[0].assignedOperationId="00000000-0000-4000-8000-000000000003";
 detail.operations[0].assignedAction={operationId:detail.operations[0].assignedOperationId,nextStatus:"dispatched"};
 detail.operations[0].checklist=[{key:"item-1",name:"Castle Bounce House",quantity:2,verified:1,damaged:0,notes:""},{key:"item-2",name:"Water Slide",quantity:1,verified:null,damaged:0,notes:""}];}
if(scenario==="pickup"||scenario==="multiday"||scenario==="completed"){detail.operations[0].status="completed";}
if(scenario==="completed"){detail.status="completed";detail.operations[1].status="completed";detail.financial!.status="paid";detail.financial!.balanceCents=0;detail.financial!.paidCents=145000;}
if(scenario==="pending"){detail.status="pending_payment";detail.jobId=null;detail.operations=[];}
if(scenario==="expired"){detail.status="expired";detail.jobId=null;detail.operations=[];}
if(scenario==="manager"){delete detail.financial;}
if(scenario==="unlinked"){detail.jobId=null;detail.status="pending_payment";detail.operations=[];}
const manifest:NonNullable<JobDetailData["rentalManifest"]>={status:"ready",rentals:[{name:"Castle Bounce House",quantity:2,resources:[]},{name:"Water Slide",quantity:1,resources:[]}],
 collection:[{name:"Castle Bounce House",quantity:2},{name:"Water Slide",quantity:1},{name:"Generator",quantity:1},{name:"Banner",quantity:2}],electrical:null};
function Preview(){
 const {colors:c}=useAppTheme(),s=useStyles();
 return <div style={{height:"100dvh",overflow:"hidden",display:"flex",flexDirection:"column",background:c.background}}>
  <div style={{overflowY:"auto",flex:"1 1 0%",minHeight:0}}><View style={s.content}>
   <Pressable style={s.back}><Text style={s.link}>‹ Back</Text></Pressable>
   <RentalWorkspace detail={detail} assigned={assigned} manifest={scenario==="unlinked"?undefined:manifest} instructions={assigned?"Use the east entrance. Set up near the pavilion.":null} onContact={()=>undefined} onMap={()=>undefined} onMessage={!assigned&&scenario!=="unlinked"?()=>undefined:undefined} onChecklist={assigned?()=>undefined:undefined}/>
   {scenario==="unlinked"?<Text style={s.link}>No linked job is available for this booking.</Text>:null}
  </View></div>
  {!["completed","unlinked","pending","expired"].includes(scenario)?<RentalPrimaryAction label={scenario==="pickup"?"Verify equipment return":assigned?"Dispatch delivery":"View delivery"} onPress={()=>undefined}/>:null}
 </div>;
}
const useStyles=createThemedStyles((c:any)=>StyleSheet.create({content:{padding:20,gap:16,paddingTop:12,paddingBottom:40},back:{minHeight:44,justifyContent:"center",alignSelf:"flex-start"},link:{color:c.blue,fontSize:16,fontWeight:"700"}}));
createRoot(document.getElementById("root")!).render(<Preview/>);
