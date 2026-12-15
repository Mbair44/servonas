/**
 * Office members can reply throughout their workspace. Technicians may only
 * reply to customers on their active assignments.
 */
export async function canReplyToMobileConversation(
 role:string, technicianId:string|undefined, key:string,
 isAssigned:(technicianId:string,customerId:string)=>Promise<boolean>,
):Promise<boolean>{
 if(["owner","admin","manager"].includes(role))return true;
 if(!technicianId||!/^customer:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key))return false;
 return isAssigned(technicianId,key.slice("customer:".length));
}
