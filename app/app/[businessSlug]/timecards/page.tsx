import Link from "next/link";
import {WorkspaceNav} from "../WorkspaceNav";
import {canManageBusiness} from "@/lib/access";
import {summarizeTimecard,tenantLocalDate,timecardQueryBounds,type TimecardPeriod} from "@/lib/timecardCalculations";
import {hours} from "@/lib/timekeeping";
import {requireWorkspace} from "@/lib/workspace";

export default async function Timecards({params,searchParams}:{params:Promise<{businessSlug:string}>;searchParams:Promise<{period?:string;q?:string}>}){
 const {businessSlug}=await params,q=await searchParams,{supabase,business,role}=await requireWorkspace(businessSlug);
 if(!canManageBusiness(role))return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/><section className="epic3-content"><div className="workspace-notice error">Only owners and administrators can review timecards.</div></section></main>;
 const [{data:periods},{data:settings},{data:employees}]=await Promise.all([
  supabase.from("pay_periods").select("id,starts_on,ends_on,status,schedule_revision_id,scheduled_payday,pay_period_schedule_revisions(time_zone,workweek_start_day,workweek_start_time)").eq("business_id",business.id).order("starts_on",{ascending:false}),
  supabase.from("business_timekeeping_settings").select("time_zone,workweek_start_day,workweek_start_time,weekly_overtime_threshold_minutes").eq("business_id",business.id).maybeSingle(),
  supabase.from("employees").select("id,preferred_name,email").eq("business_id",business.id).order("preferred_name"),
 ]);
 const allPeriods=(periods??[]) as TimecardPeriod[],today=tenantLocalDate(new Date(),settings?.time_zone??business.timezone??"UTC"),selected=allPeriods.find(period=>period.id===q.period)||allPeriods.find(period=>period.starts_on<=today&&period.ends_on>=today)||allPeriods[0];
 if(!selected)return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/><section className="epic3-content"><h1>Timecards</h1><div className="workspace-notice">No pay periods have been configured. <Link href={`/app/${businessSlug}/time-clock/pay-periods`}>Set Up Pay Periods</Link></div></section></main>;
 const safeSettings=settings??{time_zone:business.timezone??"UTC",workweek_start_day:1,workweek_start_time:"00:00",weekly_overtime_threshold_minutes:2400},bounds=timecardQueryBounds(selected,safeSettings);
 const {data:shifts}=await supabase.from("time_shifts").select("id,employee_id,clock_in_at,clock_out_at,status,time_breaks(started_at,ended_at,paid,status)").eq("business_id",business.id).lt("clock_in_at",bounds.end).or(`clock_out_at.gt.${bounds.start},status.eq.open`).order("clock_in_at",{ascending:false});
 const index=allPeriods.findIndex(period=>period.id===selected.id),previous=allPeriods[index+1],next=allPeriods[index-1];
 const rows=(employees??[]).filter(employee=>!q.q||`${employee.preferred_name} ${employee.email||""}`.toLowerCase().includes(q.q.toLowerCase())).map(employee=>{const summary=summarizeTimecard((shifts??[]).filter(shift=>shift.employee_id===employee.id),selected,safeSettings);return {...employee,summary};});
 const link=(id:string)=>`/app/${businessSlug}/timecards?period=${id}${q.q?`&q=${encodeURIComponent(q.q)}`:""}`;
 return <main className="epic3-shell"><WorkspaceNav slug={businessSlug} name={business.name}/><section className="epic3-content"><header className="epic3-header"><div><span className="sv-kicker">Workforce</span><h1>Timecards</h1><p>{selected.starts_on} – {selected.ends_on}</p></div><div>{previous&&<Link className="sv-button sv-secondary" href={link(previous.id)}>Previous</Link>} {next&&<Link className="sv-button sv-secondary" href={link(next.id)}>Next</Link>}</div></header><form className="workspace-panel"><select name="period" defaultValue={selected.id}>{allPeriods.map(period=><option value={period.id} key={period.id}>{period.starts_on} – {period.ends_on}</option>)}</select><input name="q" defaultValue={q.q} placeholder="Search employees"/><button className="sv-button">View</button></form><section className="workspace-panel"><table className="sv-table"><thead><tr><th>Employee</th><th>Regular</th><th>Overtime</th><th>Total</th><th>Issues</th><th/></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.preferred_name}</td><td>{hours(row.summary.regularSeconds)}</td><td>{hours(row.summary.overtimeSeconds)}</td><td>{hours(row.summary.totalPayableSeconds)}</td><td>{row.summary.issues.length?[...new Set(row.summary.issues)].join(", "):"—"}</td><td><Link href={`/app/${businessSlug}/timecards/${row.id}?period=${selected.id}`}>View Timecard</Link></td></tr>)}</tbody></table></section></section></main>;
}
