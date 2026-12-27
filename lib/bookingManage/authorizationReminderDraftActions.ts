"use server";
import {revalidatePath} from "next/cache";
import {redirect} from "next/navigation";
import {requireWorkspace} from "../workspace";
import {getSupabaseAdmin} from "../supabaseAdmin";
import {parseAuthorizationReminderDraft} from "./authorizationReminderDraft";

export async function readAuthorizationReminderDraft(slug:string){
 const {business,role,isPlatformAdmin}=await requireWorkspace(slug);
 if(role!=="owner"||isPlatformAdmin)return null;
 const db=getSupabaseAdmin();if(!db)return null;
 const {data,error}=await db.from("booking_authorization_reminder_settings")
  .select("rules,enabled,approved_at").eq("business_id",business.id).maybeSingle();
 if(error)return null;
 return {rules:Array.isArray(data?.rules)?data.rules as string[]:[],enabled:data?.enabled===true};
}

export async function saveAuthorizationReminderDraft(slug:string,form:FormData){
 const {business,role,isPlatformAdmin}=await requireWorkspace(slug);
 if(role!=="owner"||isPlatformAdmin)throw new Error("Owner access required.");
 const rules=parseAuthorizationReminderDraft(form.getAll("rules"));
 // Use the caller's session so the database independently verifies ownership.
 const {createSupabaseServerClient}=await import("../supabaseServer");
 const db=await createSupabaseServerClient();
 const {error}=await db.rpc("save_booking_authorization_reminder_draft",{p_business:business.id,p_rules:rules});
 if(error)throw new Error("Reminder draft could not be saved.");
 const path=`/app/${encodeURIComponent(slug)}/settings/communications`;
 revalidatePath(path);
 redirect(path+"?success="+encodeURIComponent("Reminder draft saved. Delivery remains disabled."));
}
