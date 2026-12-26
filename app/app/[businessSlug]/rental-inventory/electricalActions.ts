"use server";
import {redirect} from "next/navigation";
import {revalidatePath} from "next/cache";
import {requireWorkspace} from "@/lib/workspace";
import {canManageCustomers} from "@/lib/access";
import {optionalPositiveNumber,type DeviceSpec,type CircuitSpec} from "@/lib/electricalRequirements";

async function manager(slug:string){
 const w=await requireWorkspace(slug);
 if(!canManageCustomers(w.role))throw Error("Electrical configuration requires an owner, administrator or manager.");
 return w;
}
function parseArray(raw:FormDataEntryValue|null):Record<string,unknown>[]{
 const value:unknown=JSON.parse(String(raw??"[]").trim()||"[]");
 if(!Array.isArray(value)||value.length>50||value.some(v=>!v||typeof v!=="object"||Array.isArray(v)))throw Error("Enter a JSON array of up to 50 specifications.");
 return value;
}
function positiveInteger(raw:unknown){
 const n=optionalPositiveNumber(raw);
 if(n!==null&&(!Number.isSafeInteger(n)||n>2147483647))throw Error("Enter a positive whole number.");
 return n;
}
function text(data:FormData,key:string){return String(data.get(key)??"").trim()||null;}
function done(slug:string,message:string,error=false):never{
 revalidatePath(`/app/${slug}/rental-inventory`);
 redirect(`/app/${slug}/rental-inventory?${error?"error":"success"}=${encodeURIComponent(message)}`);
}
export async function saveElectricalProfile(slug:string,id:string,data:FormData){
 const {supabase,business}=await manager(slug);
 try{
  const state=text(data,"state");
  if(state!=="unknown"&&state!=="nonpowered"&&state!=="powered")throw Error("Choose a power state.");
  const devices:DeviceSpec[]=parseArray(data.get("devices")).map(d=>{
   const count=positiveInteger(d.count);
   if(!count)throw Error("Each device needs a positive count.");
   if(d.kind!==undefined&&d.kind!=="blower"&&d.kind!=="other")throw Error("Choose blower or other for the device kind.");
   if(d.horsepower!=null&&d.kind!=="blower")throw Error("Horsepower requires a blower device.");
   return {...(d.kind?{kind:d.kind as "blower"|"other"}:{}),count,...(d.kind==="blower"?{horsepower:optionalPositiveNumber(d.horsepower)}:{}),voltage:positiveInteger(d.voltage),amps:optionalPositiveNumber(d.amps),runningWatts:positiveInteger(d.runningWatts),startingWatts:positiveInteger(d.startingWatts),startingAmps:optionalPositiveNumber(d.startingAmps)};
  });
  if(state!=="powered"&&devices.length)throw Error("Device specifications require the powered state.");
  const {error}=await supabase.from("rental_power_profiles").upsert({business_id:business.id,inventory_item_id:id,state,devices,
   customer_instructions:text(data,"customerInstructions"),internal_instructions:text(data,"internalInstructions"),updated_at:new Date().toISOString()},{onConflict:"business_id,inventory_item_id"});
  if(error)throw Error("Electrical configuration could not be saved.");
 }catch(e){done(slug,e instanceof Error?e.message:"Invalid configuration.",true);}
 done(slug,"Electrical configuration saved.");
}
export async function saveGeneratorProfile(slug:string,id:string,data:FormData){
 const {supabase,business}=await manager(slug);
 try{
  const circuits:CircuitSpec[]=parseArray(data.get("circuits")).map(c=>{
   const voltage=positiveInteger(c.voltage),amps=optionalPositiveNumber(c.amps),outlets=positiveInteger(c.outlets);
   if(!voltage||!amps||!outlets)throw Error("Each circuit needs voltage, amps and outlets.");
   return {voltage,amps,outlets,surgeAmps:optionalPositiveNumber(c.surgeAmps)};
  });
  const {error}=await supabase.from("rental_generator_profiles").upsert({business_id:business.id,catalog_id:id,
   inventory_item_id:text(data,"inventoryItemId"),running_watts:positiveInteger(data.get("runningWatts")),surge_watts:positiveInteger(data.get("surgeWatts")),
   voltage:positiveInteger(data.get("voltage")),circuits,updated_at:new Date().toISOString()},{onConflict:"business_id,catalog_id"});
  if(error)throw Error("Generator configuration could not be saved.");
 }catch(e){done(slug,e instanceof Error?e.message:"Invalid configuration.",true);}
 done(slug,"Generator configuration saved.");
}
