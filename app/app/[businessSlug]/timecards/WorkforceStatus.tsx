import {allocateShift, hours, workweek} from "@/lib/timekeeping";
import type {requireWorkspace} from "@/lib/workspace";

type Workspace = Awaited<ReturnType<typeof requireWorkspace>>;

export async function WorkforceStatus({supabase,business,settings}:Pick<Workspace,"supabase"|"business"> & {
  settings: {enabled:boolean;time_zone:string;workweek_start_day:number;workweek_start_time:string;weekly_overtime_threshold_minutes:number}|null;
}) {
  if(!settings?.enabled)return null;
  const now=new Date(),zone=settings.time_zone;
  const config={timeZone:zone,workweekStartDay:settings.workweek_start_day,workweekStartTime:settings.workweek_start_time,weeklyOvertimeThresholdSeconds:settings.weekly_overtime_threshold_minutes*60};
  const currentWeek=workweek(now.toISOString(),config);
  const dayFormat=new Intl.DateTimeFormat("en-CA",{timeZone:zone,year:"numeric",month:"2-digit",day:"2-digit"});
  const stamp=new Intl.DateTimeFormat("en-US",{timeZone:zone,dateStyle:"medium",timeStyle:"short"});
  const today=dayFormat.format(now),since=new Date(now.getTime()-10*86400000).toISOString();
  const [{data:employees,error:employeeError},{data:shifts,error:shiftError},{data:events,error:eventError}]=await Promise.all([
    supabase.from("employees").select("id,preferred_name").eq("business_id",business.id).eq("is_active",true).order("preferred_name"),
    supabase.from("time_shifts").select("id,employee_id,clock_in_at,clock_out_at,status,time_breaks(started_at,ended_at,paid)").eq("business_id",business.id).or(`clock_out_at.gte.${since},status.eq.open`).order("clock_in_at",{ascending:false}),
    supabase.from("time_punch_events").select("shift_id,location,occurred_at").eq("business_id",business.id).not("location","is",null).gte("occurred_at",since).order("occurred_at",{ascending:false}),
  ]);
  if(employeeError||shiftError)return <section className="workspace-panel"><h2>Workforce status</h2><p>Unable to load workforce status.</p></section>;
  const rows=(employees??[]).map(employee=>{
    const mine=(shifts??[]).filter(s=>s.employee_id===employee.id);
    const open=mine.find(s=>s.status==="open"),latest=open??mine[0];
    const allocations=mine.flatMap(s=>allocateShift({clockInAt:s.clock_in_at,clockOutAt:s.clock_out_at,breaks:(s.time_breaks??[]).map(b=>({startedAt:b.started_at,endedAt:b.ended_at,paid:b.paid}))},config));
    const daily=allocations.filter(a=>dayFormat.format(new Date(a.startsAt))===today).reduce((n,a)=>n+a.payableSeconds,0);
    const weekly=allocations.filter(a=>a.workweek===currentWeek).reduce((n,a)=>n+a.payableSeconds,0);
    const location=(events??[]).find(e=>e.shift_id===latest?.id)?.location;
    return {employee,open,latest,daily,weekly,location};
  });
  return <section className="workspace-panel"><h2>Workforce status</h2><p>Completed hours in {zone}. Open shifts are excluded from hours.</p>
    <table className="sv-table"><thead><tr><th>Employee</th><th>Status</th><th>Latest shift</th><th>Today</th><th>This workweek</th><th>Recorded location</th></tr></thead>
    <tbody>{rows.map(({employee,open,latest,daily,weekly,location})=><tr key={employee.id}><td>{employee.preferred_name}</td><td>{open?"Clocked in":"Clocked out"}</td>
      <td>{latest?`${stamp.format(new Date(latest.clock_in_at))} – ${latest.clock_out_at?stamp.format(new Date(latest.clock_out_at)):"Open"}`:"—"}</td>
      <td>{hours(daily)}</td><td>{hours(weekly)}</td><td>{eventError?"Unavailable":location?JSON.stringify(location):"—"}</td></tr>)}</tbody></table></section>;
}
