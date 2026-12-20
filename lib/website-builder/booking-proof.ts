import {createHmac,timingSafeEqual} from "node:crypto";
import {uuidPattern} from "./public-contract";
const signature=(payload:string,secret:string)=>createHmac("sha256",secret).update(payload).digest("base64url");
export function issueWebsiteBookingProof(businessId:string,slug:string,secret:string|undefined,now=Date.now()):string|null{
 if(!secret||secret.length<32||!uuidPattern.test(businessId)||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))return null;
 const payload=Buffer.from(JSON.stringify({businessId,slug,expires:now+2*60*60*1000})).toString("base64url");
 return payload+"."+signature(payload,secret);
}
export function verifyWebsiteBookingProof(proof:unknown,businessId:string,slug:string,secret:string|undefined,now=Date.now()):boolean{
 if(typeof proof!=="string"||proof.length>1024||!secret||secret.length<32)return false;
 const parts=proof.split(".");if(parts.length!==2)return false;
 const expected=Buffer.from(signature(parts[0],secret)),actual=Buffer.from(parts[1]);
 if(expected.length!==actual.length||!timingSafeEqual(expected,actual))return false;
 try{const p=JSON.parse(Buffer.from(parts[0],"base64url").toString("utf8"));
  return p.businessId===businessId&&p.slug===slug&&Number.isSafeInteger(p.expires)&&p.expires>now;
 }catch{return false;}
}
