import {useEffect,useState} from "react";
import {createRoot} from "react-dom/client";
import {EmployeeManagementConsole} from "../../components/EmployeeManagementConsole";
import type {EmployeeActionState} from "../../app/app/[businessSlug]/team/workforceActions";

function values(form:FormData){
 const result:Record<string,string|string[]>={};
 for(const [key,value] of form.entries())if(typeof value==="string"){
  const old=result[key];result[key]=old===undefined?value:Array.isArray(old)?[...old,value]:[old,value];
 }
 return result;
}

function Harness(){
 const [count,setCount]=useState(0);
 const [submissions,setSubmissions]=useState(0);
 const [refreshes,setRefreshes]=useState(0);
 useEffect(()=>{const onRefresh=()=>setRefreshes(n=>n+1);document.addEventListener("test-router-refresh",onRefresh);return()=>document.removeEventListener("test-router-refresh",onRefresh);},[]);
 async function createAction(_previous:EmployeeActionState,form:FormData):Promise<EmployeeActionState>{
  setSubmissions(n=>n+1);
  await new Promise(resolve=>setTimeout(resolve,80));
  const first=String(form.get("firstName")??"").trim();
  const last=String(form.get("lastName")??"").trim();
  if(!first||!last){const field=!first?"firstName":"lastName",message=field==="firstName"?"First name is required.":"Last name is required.";return {status:"error",error:message,fieldErrors:{[field]:message},values:values(form)};}
  setCount(n=>n+1);
  return {status:"success",success:"Employee added without login access."};
 }
 return <><output data-testid="list-count">{count}</output><output data-testid="submissions">{submissions}</output><output data-testid="refreshes">{refreshes}</output><EmployeeManagementConsole businessSlug="test" businessTimezone="America/Phoenix" employees={[]} roles={[{id:"technician",name:"Technician"}]} numbering={{autoAssignEnabled:true,prefix:"",startingNumber:1001,nextNumber:1001,minimumDigits:4,allowManualOverride:true}} canEdit={true} createAction={createAction} inviteAction={async()=>{}} deactivateAction={async()=>{}} pendingInvitations={[]} resendInvitationAction={async()=>{}} revokeInvitationAction={async()=>{}}/></>;
}

createRoot(document.getElementById("root")!).render(<Harness/>);
