import {redirect} from "next/navigation";
import {createSupabaseServerClient} from "@/lib/supabaseServer";
import {isServonasPlatformAdmin} from "@/lib/platformAccess";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {updateTaxLifecycle} from "./actions";
export const dynamic="force-dynamic";
function Confirmation(){return <><label>Reason <input name="reason" required minLength={5} maxLength={500}/></label> <label>Type CONFIRM <input name="confirmation" required pattern="CONFIRM"/></label></>;}
export default async function TaxLifecyclePage({searchParams}:{searchParams:Promise<{error?:string;success?:string}>}){
 const db=await createSupabaseServerClient(),{data:{user}}=await db.auth.getUser();
 if(!user)redirect("/login?next=/app/admin/tax-lifecycle");
 if(!await isServonasPlatformAdmin(user))redirect("/app");
 const [global,tenants,audit,businesses]=await Promise.all([
  db.from("tax_lifecycle_global_control").select("paused").single(),
  db.from("tax_lifecycle_tenant_controls").select("*"),
  db.from("tax_lifecycle_control_audit").select("*").order("created_at",{ascending:false}).limit(50),
  getSupabaseAdmin()!.from("businesses").select("id,name").order("name")
 ]);
 if(global.error||tenants.error||audit.error||businesses.error)return <main><h1>Tax lifecycle</h1><p role="alert">Control data unavailable. Check the migration and permissions.</p></main>;
 const query=await searchParams;
 return <main className="workspace-panel"><h1>Stripe Tax lifecycle</h1>
 <p>Global processing is <strong>{global.data.paused?"paused":"enabled"}</strong>. Environment recognition must also be set to final_payment.</p>
 {query.error&&<p role="alert">{query.error}</p>}{query.success&&<p role="status">{query.success}</p>}
 <form action={updateTaxLifecycle}><input type="hidden" name="action" value={global.data.paused?"global_resume":"global_pause"}/><Confirmation/> <button>{global.data.paused?"Resume global processing":"Pause all processing"}</button></form>
 <h2>Tenant controls</h2>
 {(businesses.data??[]).map(b=>{const control=(tenants.data??[]).find(c=>c.business_id===b.id);return <section key={b.id}><h3>{b.name}</h3>
 <p>{control?`${control.enabled?"Enabled":"Paused"} · starts ${control.start_at} · ${control.connected_account_id}`:"Disabled"}</p>
 <form action={updateTaxLifecycle}><input type="hidden" name="businessId" value={b.id}/><input type="hidden" name="action" value={control?(control.enabled?"pause":"resume"):"activate"}/>
 {!control&&<label>Activation time (UTC, future) <input type="datetime-local" name="startAt" required/></label>}
 <Confirmation/> <button>{control?(control.enabled?"Pause tenant":"Resume tenant"):"Schedule activation"}</button></form></section>;})}
 <h2>Recheck a forward booking</h2><p>For an eligible booking paid during a pause. Requires a preserved activation snapshot and full payment.</p>
 <form action={updateTaxLifecycle}><input type="hidden" name="action" value="recheck"/><label>Business ID <input name="businessId" required/></label> <label>Booking ID <input name="bookingId" required/></label> <Confirmation/> <button>Recheck booking</button></form>
 <h2>Recent audit events</h2>{(audit.data??[]).map(a=><p key={a.id}>{a.created_at} · {a.action} · {a.business_id??"Global"} · {a.actor_id} · {a.reason}</p>)}
 </main>;
}
