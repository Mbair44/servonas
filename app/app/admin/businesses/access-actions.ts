"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {requirePlatformAdminSession} from "@/lib/adminBusinessSetup";
import {overrideKeys} from "@/components/platform-access/types";

export async function managePlatformAccess(form:FormData) {
 const {supabase}=await requirePlatformAdminSession();
 const id=String(form.get("businessId")??"");
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error("Invalid business.");
 const path="/app/admin/businesses/"+id;
 const action=String(form.get("action")??"");
 const reason=String(form.get("reason")??"").trim();
 const confirmation=String(form.get("confirmation")??"");
 const version=Number(form.get("version"));
 const plan=String(form.get("plan")??"")||null;
 const end=String(form.get("endsAt")??"");
 const endsAt=end && /^\d{4}-\d{2}-\d{2}$/.test(end)?end+"T23:59:59Z":null;
 const overrides:Record<string,boolean>={};
 for(const key of overrideKeys){const v=form.get("override_"+key);if(v==="allow"||v==="deny")overrides[key]=v==="allow";}
 if(!["grant","extend","revoke","suspend","restore","overrides"].includes(action)||!Number.isInteger(version)||reason.length<5||reason.length>1000||confirmation!=="CONFIRM"||(end&&!endsAt))
  redirect(path+"?error="+encodeURIComponent("Check the action, reason and confirmation."));
 const {error}=await supabase.rpc("platform_manage_access",{p_business_id:id,p_expected_version:version,p_action:action,p_reason:reason,p_confirmation:confirmation,p_plan:plan,p_ends_at:endsAt,p_overrides:action==="overrides"?overrides:null});
 if(error)redirect(path+"?error="+encodeURIComponent(error.code==="40001"?"Access changed. Refresh and review again.":"Access change was not applied. Check the requested action."));
 revalidatePath(path);revalidatePath("/app/app/admin/businesses");
 redirect(path+"?success="+encodeURIComponent("Access updated and audited."));
}
