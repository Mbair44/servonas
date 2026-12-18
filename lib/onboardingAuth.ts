export function safeAuthDestination(value:string|null|undefined,fallback="/app"){
 if(!value||!value.startsWith("/")||value.startsWith("//")||value.includes("\\")||
  Array.from(value).some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127))return fallback;
 try{
  const url=new URL(value,"https://servonas.invalid");
  return url.origin==="https://servonas.invalid"?url.pathname+url.search+url.hash:fallback;
 }catch{return fallback;}
}
export function onboardingJourney(value:unknown):"new"|"migrate"|"external"|null{
 return value==="new"||value==="migrate"||value==="external"?value:null;
}
export function recentSignIn(lastSignIn:string|undefined,now=Date.now()){
 const timestamp=Date.parse(lastSignIn??"");
 return Number.isFinite(timestamp)&&timestamp<=now&&now-timestamp<10*60*1000;
}

// Provider profile fields are for display only. Authorization always uses
// getUser()/auth.uid() and the verified Auth email.
export function googleDisplayName(identities:readonly {provider:string;identity_data?:Record<string,unknown>}[]|undefined){
 const data=identities?.find(i=>i.provider==="google")?.identity_data;
 if(!data)return "";
 const full=data.full_name??data.name;
 if(typeof full==="string"&&full.trim())return full.trim().slice(0,200);
 return [data.given_name,data.family_name].filter((v):v is string=>typeof v==="string"&&Boolean(v.trim())).join(" ").slice(0,200);
}
