import {requireWorkspace} from "@/lib/workspace";
import {saveBookingManagerEligibility} from "./bookingManagerActions";
export async function BookingManagerSettings({slug}:{slug:string}){
 const {supabase,business,role,isPlatformAdmin}=await requireWorkspace(slug);
 if(isPlatformAdmin||!["owner","admin"].includes(role))return null;
 const {data:members,error}=await supabase.from("business_members").select("user_id").eq("business_id",business.id).eq("role","manager");
 if(error)return <p>Manager eligibility is unavailable.</p>;
 const rows=await Promise.all((members??[]).map(async member=>{
  const result=await supabase.rpc("get_booking_notification_settings",{p_business:business.id,p_user:member.user_id});
  const settings=Array.isArray(result.data)?result.data[0]:result.data;
  return {id:member.user_id,enabled:settings?.manager_enabled===true,available:!result.error&&!!settings};
 }));
 return <section className="workspace-panel notification-preference-form"><h2>Manager booking alerts</h2>
 <p>Choose which managers can receive New Bookings alerts. Financial permissions remain separate.</p>
 {rows.length===0?<p>No managers are available.</p>:rows.map(row=><form key={row.id} action={saveBookingManagerEligibility.bind(null,slug)}>
 <input type="hidden" name="userId" value={row.id}/><label><input type="checkbox" name="enabled" defaultChecked={row.enabled} disabled={!row.available}/> Manager {row.id}</label>
 <button className="sv-button" disabled={!row.available}>Save manager eligibility</button></form>)}</section>;
}
