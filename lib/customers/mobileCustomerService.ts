import type {SupabaseClient} from "@supabase/supabase-js";
import {isPotentialCustomerDuplicate,isValidCrmEmail,isValidCrmPhone,customerWriteErrorMessage} from "@/lib/crmValidation";
import {formatPhoneInput} from "@servonas/shared";

type CustomerCreateInput={businessId:string;userId:string;firstName:string;lastName?:string;companyName?:string;email?:string;phone:string;confirmDuplicate?:boolean;fields?:Record<string,unknown>};

export async function searchCustomers(db:SupabaseClient,businessId:string,q:string,limit:number,offset:number){
 const safe=q.trim().replace(/[%_,()]/g," ");let query=db.from("customers").select("id,first_name,last_name,company_name,email,phone",{count:"exact"}).eq("business_id",businessId).eq("is_deleted",false).eq("is_active",true).order("created_at",{ascending:false}).range(offset,offset+limit-1);if(safe)query=query.or(`first_name.ilike.%${safe}%,last_name.ilike.%${safe}%,company_name.ilike.%${safe}%,email.ilike.%${safe}%,phone.ilike.%${safe}%`);const {data,error,count}=await query;if(error)throw new Error("Customer search is temporarily unavailable.");return{items:data??[],total:count??0};
}

/** Matches the production customer schema, whose last_name is NOT NULL with an empty-string default. */
export function customerInsertPayload(input:CustomerCreateInput){
 const email=(input.email??"").trim().toLowerCase();
 return {...input.fields,business_id:input.businessId,first_name:input.firstName.trim(),last_name:input.lastName?.trim()||"",company_name:input.companyName?.trim()||null,email:email||null,phone:formatPhoneInput(input.phone),created_by:input.userId,updated_by:input.userId};
}

export async function createCustomerRecord(db:SupabaseClient,input:CustomerCreateInput){
 const email=(input.email??"").trim().toLowerCase(),phone=input.phone.trim();if(!input.firstName.trim()||!isValidCrmEmail(email)||!phone||!isValidCrmPhone(phone))throw new Error("Enter a valid customer name, email, and phone.");const {data:all}=await db.from("customers").select("id,first_name,last_name,email,phone").eq("business_id",input.businessId).eq("is_deleted",false).limit(250);const duplicate=(all??[]).find(row=>isPotentialCustomerDuplicate(row,email,phone));if(duplicate&&!input.confirmDuplicate)return{duplicate};const {data,error}=await db.from("customers").insert(customerInsertPayload(input)).select("id,first_name,last_name,company_name,email,phone").single();if(error||!data){console.error("Customer database insert failed",{operation:"mobile_customers.insert",code:error?.code??"unknown"});throw new Error(customerWriteErrorMessage(error??undefined,"created"));}return{customer:data,duplicate:null};
}
