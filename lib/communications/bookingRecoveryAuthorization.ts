/** Only workspace members with management authority may recover communications. */
export function canRecoverBookingCommunications(role:string|null|undefined){
 return role==="owner"||role==="admin"||role==="manager";
}

export function isRecoverySameOrigin(request:Request){
 const origin=request.headers.get("origin");
 if(!origin)return false;
 try{return new URL(origin).origin===new URL(request.url).origin && origin===new URL(origin).origin;}
 catch{return false;}
}
