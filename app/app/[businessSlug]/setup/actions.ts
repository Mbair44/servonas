"use server";
import {redirect} from "next/navigation";
import {requireWorkspace} from "@/lib/workspace";
import {validGoals,type SetupGoal,type SetupProgress} from "@/lib/personalizedSetup";

type Change={goals:SetupGoal[]}|{task:SetupGoal;state:"opened"|"deferred"|"active"};
export async function updateSetup(slug:string,version:number,change:Change):Promise<
 {ok:true;data:SetupProgress}|{ok:false;message:string;conflict:boolean}
>{
 if(typeof slug!=="string"||!Number.isSafeInteger(version)||version<1||!change||typeof change!=="object")return {ok:false,conflict:false,message:"Invalid setup change."};
 const goals="goals" in change?change.goals:null;
 const task="task" in change?change.task:null;
 const state="state" in change?change.state:null;
 if((goals!==null&&!validGoals(goals))||(goals===null&&(!validGoals([task])||!["opened","deferred","active"].includes(state??""))))return {ok:false,conflict:false,message:"Invalid setup change."};
 const {supabase,business,role}=await requireWorkspace(slug);
 if(role!=="owner"&&role!=="admin")return {ok:false,conflict:false,message:"Only workspace owners and admins can change setup."};
 const {data,error}=await supabase.rpc("update_personalized_workspace_setup",{
  p_business:business.id,p_expected:version,p_goals:goals,p_task:task,p_state:state
 });
 if(error||!data||!validGoals(data.goals)||!Number.isSafeInteger(data.version))return {ok:false,conflict:error?.code==="40001",message:error?.code==="40001"?"Setup changed on another device. Reload to see the latest preferences.":"Could not save setup. Please try again."};
 return {ok:true,data:data as SetupProgress};
}

export async function startSetup(slug:string){
 const {supabase,business,role}=await requireWorkspace(slug);
 if(role!=="owner"&&role!=="admin")throw new Error("Workspace access denied.");
 const {error}=await supabase.rpc("start_personalized_workspace_setup",{p_business:business.id});
 if(error)redirect(`/app/${encodeURIComponent(slug)}/settings?error=Setup+could+not+be+started`);
 redirect(`/app/${encodeURIComponent(slug)}/setup`);
}
