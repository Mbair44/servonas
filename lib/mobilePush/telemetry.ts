import {createHash} from "node:crypto";

export function pushTraceId(messageId:string){
 return createHash("sha256").update(`servonas-mobile-push:${messageId}`).digest("hex").slice(0,24);
}

export function logPushEvent(event:string,fields:Record<string,unknown>={}){
 console.info(`mobile_push.${event}`,fields);
}
