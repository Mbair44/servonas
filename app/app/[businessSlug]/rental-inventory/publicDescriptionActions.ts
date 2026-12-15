"use server";
import {requireWorkspace} from "@/lib/workspace";
import {canManageCustomers} from "@/lib/access";
import {revalidatePath} from "next/cache";
export async function savePublicAddonDescription(slug:string,id:string,data:FormData){
 const {supabase,business,role}=await requireWorkspace(slug);
 if(!canManageCustomers(role))throw Error("Permission denied.");
 const description=String(data.get("publicDescription")??"").trim();
 if(description.length>1000)throw Error("Public description is too long.");
 const internal=data.has("internalDescription")?String(data.get("internalDescription")??"").trim():undefined;
 if(internal!==undefined&&internal.length>4000)throw Error("Internal description is too long.");
 const {error}=await supabase.from("job_addon_catalog").update({public_description:description||null,...(internal!==undefined?{description:internal||null}:{})}).eq("business_id",business.id).eq("id",id);
 if(error)throw Error("Public description could not be saved.");
 revalidatePath(`/app/${slug}/rental-inventory`);
}
