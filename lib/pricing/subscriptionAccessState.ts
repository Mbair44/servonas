/** Matches the existing subscription webhook grace policy. */
export function subscriptionAccessState(status:string,now=new Date()){
 const active=status==="active"||status==="trialing",grace=status==="past_due";
 return {active,grace,endsAt:active?null:now.toISOString(),
  graceEndsAt:grace?new Date(now.getTime()+7*86_400_000).toISOString():null};
}
