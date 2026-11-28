import Link from "next/link";
import {WorkspaceNav} from "../../WorkspaceNav";
import {canManageBusiness} from "@/lib/access";
import {requireWorkspace} from "@/lib/workspace";
import {hours,payableSeconds} from "@/lib/timekeeping";
export default async function Timecard({params}:{params:Promise<{businessSlug:string;employeeId:string}>}){
 const {businessSlug,employeeId}=await params,{supabase,business,role}=await requireWorkspace(businessSlug);
 if(!canManageBusiness(role))return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/><section className="epic3-content"><div className="workspace-notice error">Only owners and administrators can review timecards.</div></section></main>;
 const [{data:employee},{data:settings},{data:shifts}]=await Promise.all([
  supabase.from("employees").select("id,preferred_name").eq("business_id",business.id).eq("id",employeeId).maybeSingle(),
  supabase.from("business_timekeeping_settings").select("time_zone").eq("business_id",business.id).maybeSingle(),
  supabase.from("time_shifts").select("id,clock_in_at,clock_out_at,status,time_breaks(started_at,ended_at,paid,status)").eq("business_id",business.id).eq("employee_id",employeeId).order("clock_in_at",{ascending:false}),
 ]);
 if(!employee)return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/><section className="epic3-content"><div className="workspace-notice error">Employee not found.</div></section></main>;
 const zone=settings?.time_zone??"UTC",format=new Intl.DateTimeFormat("en-US",{timeZone:zone,dateStyle:"medium",timeStyle:"short"});
 return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/><section className="epic3-content"><header className="epic3-header"><div><Link href={`/app/${businessSlug}/timecards`}>Timecards</Link><h1>{employee.preferred_name}</h1><p>Recorded shifts are read-only.</p></div></header><section className="workspace-panel"><h2>Shifts</h2>{(shifts??[]).map((shift:any)=>{const breaks=(shift.time_breaks??[]).map((item:any)=>({startedAt:item.started_at,endedAt:item.ended_at,paid:item.paid}));return <article key={shift.id}><strong>{format.format(new Date(shift.clock_in_at))}</strong><p>{shift.clock_out_at?format.format(new Date(shift.clock_out_at)):"Open shift"} · {shift.clock_out_at?hours(payableSeconds({clockInAt:shift.clock_in_at,clockOutAt:shift.clock_out_at,breaks})):"Requires review"}</p>{breaks.map((item:any,index:number)=><small key={index}>{item.paid?"Paid":"Unpaid"} break · {format.format(new Date(item.startedAt))} – {item.endedAt?format.format(new Date(item.endedAt)):"Open"}<br/></small>)}</article>;})}</section></section></main>;
}
