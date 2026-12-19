import {requireWorkspace} from "../workspace";
import {canManageBusiness} from "../access";
import {validateDocument, type WebsiteDocument} from "./document";

// Workspace membership resolves the ID. Callers supply a slug, never a business ID or plan.
// Database functions independently authorize every write.
async function manager(slug:string) {
 const context = await requireWorkspace(slug);
 if(!canManageBusiness(context.role)) throw new Error("Owner or admin required");
 return context;
}
function checked(doc:unknown):WebsiteDocument {
 if(!validateDocument(doc)) throw new Error("Invalid website document");
 return doc;
}
export async function optInWebsite(slug:string,doc:unknown) {
 const {supabase,business,role}=await manager(slug);
 if(role!=="owner") throw new Error("Owner opt-in required");
 const {data,error}=await supabase.rpc("website_visual_opt_in",{b:business.id,d:checked(doc)});
 if(error) throw error;
 return data as string;
}
export async function saveWebsiteDraft(slug:string,version:number,doc:unknown) {
 const {supabase,business}=await manager(slug);
 if(!Number.isSafeInteger(version)||version<1) throw new Error("Invalid version");
 const {data,error}=await supabase.rpc("website_visual_save",{b:business.id,expected:version,d:checked(doc)});
 if(error) throw error;
 return data as number;
}
export async function publishWebsiteRevision(slug:string,version:number) {
 const {supabase,business}=await manager(slug);
 if(!Number.isSafeInteger(version)||version<1) throw new Error("Invalid version");
 const {data,error}=await supabase.rpc("website_visual_publish",{b:business.id,expected:version});
 if(error) throw error;
 return data as string;
}
export async function rollbackWebsiteRevision(slug:string,revision:string) {
 const {supabase,business}=await manager(slug);
 const {error}=await supabase.rpc("website_visual_rollback",{b:business.id,revision});
 if(error) throw error;
}
