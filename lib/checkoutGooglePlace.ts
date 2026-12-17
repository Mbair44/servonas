import {verifyGooglePlace,type VerifiedGoogleAddress} from "./googleAddress";

// Cache only server-verified provider responses. Scope to the tenant and bound
// both retention and size. Failed lookups are never cached.
export function createCheckoutPlaceVerifier(
 verify:typeof verifyGooglePlace=verifyGooglePlace,
 now:()=>number=Date.now,
){
 const entries=new Map<string,{expires:number;value:Promise<VerifiedGoogleAddress|null>}>();
 return async function verifyCheckoutPlace(business:string,placeId:string){
  if(!business||!placeId||placeId.length>512)return null;
  const key=JSON.stringify([business.toLowerCase(),placeId]);
  const existing=entries.get(key);
  if(existing&&existing.expires>now())return existing.value;
  if(existing)entries.delete(key);
  if(entries.size>=256)entries.delete(entries.keys().next().value!);
  const value=Promise.resolve().then(()=>verify(placeId));
  const entry={expires:now()+60_000,value};
  entries.set(key,entry);
  try{
   const result=await value;
   if(!result&&entries.get(key)===entry)entries.delete(key);
   return result;
  }catch(error){if(entries.get(key)===entry)entries.delete(key);throw error;}
 };
}
export const verifyCheckoutPlace=createCheckoutPlaceVerifier();
