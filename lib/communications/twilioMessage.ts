import {sendTenantTwilioMessage} from "../twilio/messageUsage.ts";
/** Legacy adapter. A trusted tenant and durable source are mandatory. */
export async function sendTwilioMessage(input:{businessId:string;sourceId:string;to:string;body:string}){
 return sendTenantTwilioMessage({...input,sourceType:"legacy_adapter"});
}
