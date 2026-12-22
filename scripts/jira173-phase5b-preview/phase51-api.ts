import type {AssignmentContext,AssignmentRequest,AssignmentTarget} from "@servonas/shared";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0");
const employees=[{id:id(1),name:"Alex Morgan"},{id:id(2),name:"Jordan Lee"},{id:id(3),name:"Taylor Brooks"}];
const context:AssignmentContext={jobId:id(10),jobNumber:321,title:"Desert School Fair",timezone:"America/Phoenix",employees,
 windows:[{type:"delivery",operationId:id(11),startsAt:"2026-12-22T15:00:00Z",endsAt:"2026-12-22T16:00:00Z",confirmed:true,editable:true,assignments:[{id:id(21),technicianId:id(1),role:"primary"}]},
 {type:"pickup",operationId:id(12),startsAt:"2026-12-23T00:00:00Z",endsAt:"2026-12-23T01:00:00Z",confirmed:false,editable:true,assignments:[]},
 {type:"job",operationId:null,startsAt:"2026-12-22T15:00:00Z",endsAt:"2026-12-23T01:00:00Z",confirmed:true,editable:true,assignments:[]}]};
export const mobileAssignmentContext=async()=>context;
export const mobileAssignmentAvailability=async(_b:string,_j:string,_t:AssignmentTarget,tech:string)=>({conflict:tech===id(3)?"Technician has an overlapping rental operation.":null});
let failed=false;
export const mobileSaveAssignment=async(_b:string,_j:string,r:AssignmentRequest)=>{
 if(new URLSearchParams(location.search).get("failure")==="1"&&!failed){failed=true;throw new Error("Connection interrupted. Review and retry.");}
 return {results:[{type:r.target==="both"?"delivery" as const:r.target,ok:true}]};
};
