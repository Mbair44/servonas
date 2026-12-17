"use server";
import {revalidatePath} from "next/cache";
import {packageImagePath} from "@/lib/packageImage";
import {getSupabaseAdmin} from "@/lib/supabaseAdmin";
import {redirect} from "next/navigation";
import {canManageBusiness} from "@/lib/access";
import {requireWorkspace} from "@/lib/workspace";

type Item={inventoryItemId:string;quantity:number;upgradePriceCents:number};
type Group={name:string;selectionMode:"fixed"|"customer_selectable";minSelections:number;maxSelections:number;items:Item[]};
type Addon={inventoryItemId:string;quantity:number;priceAdjustmentCents:number;required:boolean};
type SavedPackage={id:string;updated_at:string;status:string;[key:string]:any};
export type PackageMutationResult={ok:true;bundleId:string;message:string;bundle:SavedPackage}|{ok:false;error:string};
const path=(slug:string,message:string)=>`/app/${encodeURIComponent(slug)}/marketing/bundles?${message}`;
const integer=(value:unknown,min=0)=>{const result=Number(value);if(!Number.isSafeInteger(result)||result<min)throw Error("Review the bundle prices and quantities.");return result;};
function structure(value:FormDataEntryValue|null):{groups:Group[];addons:Addon[]}{let parsed:unknown;try{parsed=JSON.parse(String(value??""));}catch{throw Error("The bundle configuration is invalid.");}const input=parsed as {groups?:unknown;addons?:unknown};if(!input||!Array.isArray(input.groups)||!input.groups.length||!Array.isArray(input.addons))throw Error("Add at least one included-item group.");const groups:Group[]=input.groups.map((raw:any)=>{const items:Item[]=Array.isArray(raw.items)?raw.items.map((item:any)=>({inventoryItemId:String(item.inventoryItemId??""),quantity:integer(item.quantity,1),upgradePriceCents:integer(item.upgradePriceCents)})):[];const selectionMode:Group["selectionMode"]=raw.selectionMode==="customer_selectable"?"customer_selectable":"fixed",min=integer(raw.minSelections),max=integer(raw.maxSelections);if(!String(raw.name??"").trim()||!items.length||max<min||(selectionMode==="fixed"&&(min!==items.length||max!==items.length))||new Set(items.map(item=>item.inventoryItemId)).size!==items.length||items.some(item=>!item.inventoryItemId))throw Error("Review each bundle group.");return{name:String(raw.name).trim().slice(0,120),selectionMode,minSelections:min,maxSelections:max,items};});const addons:Addon[]=input.addons.map((raw:any)=>({inventoryItemId:String(raw.inventoryItemId??""),quantity:integer(raw.quantity,1),priceAdjustmentCents:integer(raw.priceAdjustmentCents),required:raw.required===true}));if(new Set(addons.map(item=>item.inventoryItemId)).size!==addons.length||addons.some(item=>!item.inventoryItemId))throw Error("Review the bundle add-ons.");return{groups,addons};}

async function adminContext(slug:string){
 const {business,user,role}=await requireWorkspace(slug);
 if(!canManageBusiness(role))throw Error("Only owners and administrators can manage bundles.");
 return {business,user};
}

type Context=Awaited<ReturnType<typeof adminContext>>;

async function transact(context:Context,id:string|null,operation:string,input:object,message:string,requestId=crypto.randomUUID()):Promise<PackageMutationResult>{
 const db=getSupabaseAdmin();
 if(!db)throw Error("Package administration is unavailable.");
 const {data,error}=await db.rpc("mutate_rental_package",{
  p_business:context.business.id,p_actor:context.user.id,p_id:id,
  p_operation:operation,p_request:requestId,p_input:input,
 });
 if(error||!data){
  console.error("Rental package mutation failed",{businessId:context.business.id,actorId:context.user.id,packageId:id,operation,requestId,code:error?.code??null,message:error?.message??null,details:error?.details??null,hint:error?.hint??null});
  if(error?.code==="40001"||error?.code==="22023")return {ok:false,error:error.message};
  if(error?.code==="23505")return {ok:false,error:"A package or component with these details already exists."};
  return {ok:false,error:"Package changes could not be saved. Check the details or retry."};
 }
 console.info("Rental package mutation succeeded",{businessId:context.business.id,packageId:data.id,operation,requestId});
 return {ok:true,bundleId:data.id,bundle:data,message};
}

function failure(error:unknown):PackageMutationResult{
 return {ok:false,error:error instanceof Error?error.message:"Package changes could not be saved."};
}

/** Canonical mutation for localized package editors. */
export async function mutateBundle(slug:string,data:FormData):Promise<PackageMutationResult>{
 try{
  const context=await adminContext(slug), id=String(data.get("id")??"").trim()||null;
  return await transact(context,id,"save",{
   name:String(data.get("name")??"").trim(),slug:String(data.get("slug")??"").trim().toLowerCase(),
   weekday:integer(data.get("weekdayPriceCents")),weekend:integer(data.get("weekendPriceCents")),
   allowPromotions:data.get("allowPromotions")==="on",description:String(data.get("description")??"").trim()||null,
   revision:String(data.get("revision")??"")||null,...structure(data.get("structure")),
  },id?"Package saved.":"Package created as a draft.",String(data.get("requestId")??"")||undefined);
 }catch(error){return failure(error);}
}

export async function saveBundle(slug:string,data:FormData){
 const result=await mutateBundle(slug,data);
 revalidatePath(`/app/${slug}/marketing/bundles`);
 redirect(result.ok?path(slug,"success="+encodeURIComponent(result.message)):path(slug,"error="+encodeURIComponent(result.error)));
}

export async function mutateDuplicateBundle(slug:string,id:string,requestId?:string):Promise<PackageMutationResult>{
 try{return await transact(await adminContext(slug),id,"duplicate",{},"Package duplicated as a private draft.",requestId);}
 catch(error){return failure(error);}
}

export async function mutatePackageStatus(slug:string,id:string,status:"draft"|"published"|"archived",revision?:string,requestId?:string):Promise<PackageMutationResult>{
 try{return await transact(await adminContext(slug),id,"status",{status,revision},`Package ${status}.`,requestId);}
 catch(error){return failure(error);}
}

export async function mutatePackageLifecycle(slug:string,id:string,operation:"restore"|"delete",revision?:string,requestId?:string):Promise<PackageMutationResult>{
 try{const context=await adminContext(slug),db=getSupabaseAdmin();if(!db)throw Error("Package administration is unavailable.");const {data,error}=await db.rpc("mutate_rental_package_lifecycle",{p_business:context.business.id,p_actor:context.user.id,p_id:id,p_operation:operation,p_request:requestId??crypto.randomUUID(),p_revision:revision??null});if(error||!data){if(error?.code==="23514"||error?.code==="22023"||error?.code==="40001")return {ok:false,error:error.message};return {ok:false,error:"Package lifecycle change could not be saved. Retry."};}return {ok:true,bundleId:id,bundle:data,message:operation==="delete"?"Package deleted.":"Package restored as a draft."};}catch(error){return failure(error);}
}

export async function mutatePackagePresentation(slug:string,id:string,changes:{customerVisible?:boolean;checkoutUpsellEligible?:boolean;displayOrder?:number;imageUrl?:string|null},revision?:string,requestId?:string):Promise<PackageMutationResult>{
 try{
  const context=await adminContext(slug);
  const {displayOrder,customerVisible,checkoutUpsellEligible,imageUrl}=changes;
  if(imageUrl!==undefined&&imageUrl!==null){
   const imagePath=packageImagePath(imageUrl,context.business.id,process.env.NEXT_PUBLIC_SUPABASE_URL);
   if(!imagePath)throw Error("Choose an uploaded package image from this business.");
   const storage=getSupabaseAdmin()?.storage.from("inventory-images");
   if(!storage)throw Error("Package image storage is unavailable.");
   const {data,error}=await storage.list(imagePath.slice(0,imagePath.lastIndexOf("/")));
   if(error||!data?.some(file=>file.name==="display.webp")||!data.some(file=>file.name==="thumb.webp"))
    throw Error("Package image upload is incomplete. Upload it again before saving.");
  }
  return await transact(context,id,"presentation",{displayOrder,customerVisible,checkoutUpsellEligible,imageUrl,revision},"Package presentation updated.",requestId);
 }catch(error){return failure(error);}
}

export async function duplicateBundle(slug:string,id:string){
 const result=await mutateDuplicateBundle(slug,id);
 revalidatePath(`/app/${slug}/marketing/bundles`);
 redirect(result.ok?path(slug,"success="+encodeURIComponent(result.message)):path(slug,"error="+encodeURIComponent(result.error)));
}
