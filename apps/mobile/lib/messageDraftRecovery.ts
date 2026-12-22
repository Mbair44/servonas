// SecureStore accepts only letters, digits, underscores, dots and hyphens.
// Keep existing valid keys for UUID identities so outstanding submissions remain recoverable.
const identityUuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function messagePendingKey(userId:string|null|undefined,businessId:string,scope:string):string|null {
 if(!userId||!businessId||!scope)return null;
 const legacy=`servonas.message.pending.${userId}.${businessId}.${scope}`;
 if(identityUuid.test(userId)&&identityUuid.test(businessId)&&/^[\w.-]+$/.test(legacy))return legacy;
 const identity=JSON.stringify([userId,businessId,scope]);
 const encoded=identity.split("").map(c=>c.charCodeAt(0).toString(16).padStart(4,"0")).join("");
 return "servonas.message.pending.v2."+encoded;
}

export type DraftRecovery =
 | {kind:"loading"|"empty"|"unavailable"|"corrupt"}
 | {kind:"pending";requestId:string};
type DraftStore={getItemAsync:(key:string)=>Promise<string|null>};
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function recoverMessageDraft(store:DraftStore,key:string|null):Promise<DraftRecovery>{
 if(!key)return {kind:"unavailable"};
 try{
  const value=await store.getItemAsync(key);
  if(value===null)return {kind:"empty"};
  if(!uuid.test(value))return {kind:"corrupt"};
  return {kind:"pending",requestId:value};
 }catch{return {kind:"unavailable"};}
}

export function confirmedSubmission(value:unknown):boolean{
 if(!value||typeof value!=="object")return false;
 const result=value as {submitted?:unknown;uncertain?:unknown};
 return result.submitted===true&&result.uncertain===false;
}
