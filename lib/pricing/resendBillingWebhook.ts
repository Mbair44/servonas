import {createHmac,timingSafeEqual} from "node:crypto";

// Resend uses Svix's signed raw-body format. Reject stale or malformed requests.
export function verifyResendBillingSignature(raw:string,headers:Headers,secret:string,now=Date.now()):string|null {
 const id=headers.get("svix-id"),timestamp=headers.get("svix-timestamp"),signature=headers.get("svix-signature");
 if(!id||!timestamp||!signature||!/^\d+$/.test(timestamp)||Math.abs(now/1000-Number(timestamp))>300)return null;
 const encoded=secret.startsWith("whsec_")?secret.slice(6):secret;
 if(!encoded)return null;
 const key=Buffer.from(encoded,"base64");
 if(!key.length)return null;
 const expected=createHmac("sha256",key).update(`${id}.${timestamp}.${raw}`).digest();
 for(const item of signature.split(" ")){
  const [version,value]=item.split(",");
  if(version!=="v1"||!value)continue;
  const candidate=Buffer.from(value,"base64");
  if(candidate.length===expected.length&&timingSafeEqual(candidate,expected))return id;
 }
 return null;
}
